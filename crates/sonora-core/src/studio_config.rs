use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use crate::ghost_ref::GhostReferenceMode;
use crate::math::{fin0, StudioPlinthProfile};
use crate::preset::PresentationMode;

pub const STUDIO_SCENE_SLOT_COUNT: usize = 8;

static TMP_FILE_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Saved visual studio scene snapshot (`Ctrl+1..8` Save / `Alt+1..8` Recall).
///
/// Cold-boot safety invariant: never stores or restores wet DSP/EQ state.
#[derive(Clone, Debug, PartialEq)]
pub struct StudioSceneSlot {
    pub name: String,
    pub preset_id: String,
    pub plinth_kind: StudioPlinthProfile,
    pub custom_params: [f32; 3],
    pub camera_yaw_rad: f32,
    pub camera_pitch_rad: f32,
    pub camera_distance: f32,
    pub ghost_ref_mode: GhostReferenceMode,
}

impl StudioSceneSlot {
    pub fn sanitize(&mut self) {
        for p in &mut self.custom_params {
            *p = fin0(*p).clamp(0.0, 1.0);
        }
        self.camera_yaw_rad = fin0(self.camera_yaw_rad);
        self.camera_pitch_rad = fin0(self.camera_pitch_rad).clamp(
            -89.0_f32.to_radians(),
            89.0_f32.to_radians(),
        );
        let d = fin0(self.camera_distance);
        self.camera_distance = if d <= 0.05 { 0.92 } else { d.clamp(0.05, 32.0) };
    }
}

/// Visual-only local configuration persisted atomically to `sonora-studio.json`.
///
/// Cold-boot safety invariant: contains ZERO audio DSP/EQ fields and never
/// auto-enables wet DSP on startup.
#[derive(Clone, Debug, PartialEq)]
pub struct StudioVisualConfig {
    pub last_preset_id: String,
    pub last_plinth_kind: StudioPlinthProfile,
    pub presentation_mode: PresentationMode,
    pub top_bar_pinned: bool,
    pub input_gain_db: f32,
    pub dual_bay_enabled: bool,
    pub right_preset_id: Option<String>,
    pub right_presentation_mode: Option<PresentationMode>,
    pub right_custom_params: Option<[f32; 3]>,
    pub favorites: Vec<String>,
    pub per_preset_params: BTreeMap<String, [f32; 3]>,
    pub scenes: [Option<StudioSceneSlot>; STUDIO_SCENE_SLOT_COUNT],
}

impl Default for StudioVisualConfig {
    fn default() -> Self {
        Self {
            last_preset_id: "hw-str-d2020".to_string(),
            last_plinth_kind: StudioPlinthProfile::ObsidianSlate,
            presentation_mode: PresentationMode::BareSpectrum,
            top_bar_pinned: true,
            input_gain_db: 0.0,
            dual_bay_enabled: false,
            right_preset_id: None,
            right_presentation_mode: None,
            right_custom_params: None,
            favorites: Vec::new(),
            per_preset_params: BTreeMap::new(),
            scenes: std::array::from_fn(|_| None),
        }
    }
}

/// Injectable persistence target so unit tests and headless runs never touch real user directories.
#[derive(Clone, Debug)]
pub enum StudioConfigStore {
    InMemory(StudioVisualConfig),
    FilePath {
        path: PathBuf,
        config: StudioVisualConfig,
    },
}

impl StudioConfigStore {
    pub fn new_in_memory() -> Self {
        Self::InMemory(StudioVisualConfig::default())
    }

    pub fn open_path(path: PathBuf) -> Self {
        let config = StudioVisualConfig::load_from_path(&path).unwrap_or_default();
        Self::FilePath { path, config }
    }

    pub fn config(&self) -> &StudioVisualConfig {
        match self {
            Self::InMemory(c) | Self::FilePath { config: c, .. } => c,
        }
    }

    pub fn config_mut(&mut self) -> &mut StudioVisualConfig {
        match self {
            Self::InMemory(c) | Self::FilePath { config: c, .. } => c,
        }
    }

    pub fn persist(&self) -> Result<(), String> {
        match self {
            Self::InMemory(_) => Ok(()),
            Self::FilePath { path, config } => config.save_atomic_to_path(path),
        }
    }
}

fn plinth_to_str(p: StudioPlinthProfile) -> &'static str {
    p.slug()
}

fn plinth_from_str(s: &str) -> StudioPlinthProfile {
    match s.trim().to_ascii_lowercase().as_str() {
        "kissaten_walnut" | "walnut" => StudioPlinthProfile::KissatenWalnut,
        "cleanroom_titanium" | "titanium" => StudioPlinthProfile::CleanroomTitanium,
        "oled_void" | "oled_midnight_void" | "void" => StudioPlinthProfile::OledMidnightVoid,
        _ => StudioPlinthProfile::ObsidianSlate,
    }
}

fn ghost_ref_to_str(m: GhostReferenceMode) -> &'static str {
    match m {
        GhostReferenceMode::Off => "off",
        GhostReferenceMode::HarmanNeutralMaster => "harman_neutral_master",
        GhostReferenceMode::AnalogTape15Ips => "analog_tape_15ips",
        GhostReferenceMode::ModernSubPunch => "modern_sub_punch",
        GhostReferenceMode::CapturedLiveTrack => "captured_live_track",
    }
}

fn ghost_ref_from_str(s: &str) -> GhostReferenceMode {
    match s.trim().to_ascii_lowercase().as_str() {
        "harman_neutral_master" | "harman_studio" | "harman" => {
            GhostReferenceMode::HarmanNeutralMaster
        }
        "analog_tape_15ips" | "pink_3db" | "15ips" => GhostReferenceMode::AnalogTape15Ips,
        "modern_sub_punch" | "ebu_broadcast" | "sub" => GhostReferenceMode::ModernSubPunch,
        "captured_live_track" | "captured_ab" | "live" => GhostReferenceMode::CapturedLiveTrack,
        _ => GhostReferenceMode::Off,
    }
}

/// Resolves the platform-native user configuration path for `sonora-studio.json`:
/// - Windows: `%APPDATA%/Sonora/sonora-studio.json` (fallback `%USERPROFILE%/AppData/Roaming/Sonora/sonora-studio.json`)
/// - Linux/macOS: `$XDG_CONFIG_HOME/sonora/sonora-studio.json` or `$HOME/.config/sonora/sonora-studio.json`
pub fn default_studio_config_path() -> Option<PathBuf> {
    if cfg!(windows) {
        if let Some(appdata) = std::env::var_os("APPDATA").filter(|v| !v.is_empty()) {
            return Some(PathBuf::from(appdata).join("Sonora").join("sonora-studio.json"));
        }
        if let Some(profile) = std::env::var_os("USERPROFILE").filter(|v| !v.is_empty()) {
            return Some(
                PathBuf::from(profile)
                    .join("AppData")
                    .join("Roaming")
                    .join("Sonora")
                    .join("sonora-studio.json"),
            );
        }
        return None;
    }

    if let Some(xdg) = std::env::var_os("XDG_CONFIG_HOME").filter(|v| !v.is_empty()) {
        return Some(PathBuf::from(xdg).join("sonora").join("sonora-studio.json"));
    }
    if let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) {
        return Some(
            PathBuf::from(home)
                .join(".config")
                .join("sonora")
                .join("sonora-studio.json"),
        );
    }
    None
}

impl StudioVisualConfig {
    pub fn is_favorite(&self, preset_id: &str) -> bool {
        self.favorites.iter().any(|id| id == preset_id)
    }

    /// Toggles `preset_id` in the sorted, deduplicated favorites list.
    /// Returns `true` if `preset_id` is now a favorite.
    pub fn toggle_favorite(&mut self, preset_id: &str) -> bool {
        if let Some(pos) = self.favorites.iter().position(|id| id == preset_id) {
            self.favorites.remove(pos);
            false
        } else {
            self.favorites.push(preset_id.to_string());
            self.favorites.sort();
            self.favorites.dedup();
            true
        }
    }

    pub fn set_preset_params(&mut self, preset_id: &str, params: [f32; 3]) {
        let clean = params.map(|v| fin0(v).clamp(0.0, 1.0));
        self.per_preset_params.insert(preset_id.to_string(), clean);
    }

    pub fn preset_params(&self, preset_id: &str) -> Option<[f32; 3]> {
        self.per_preset_params.get(preset_id).copied()
    }

    pub fn sanitize_in_place(&mut self) {
        self.input_gain_db = fin0(self.input_gain_db).clamp(-12.0, 24.0);
        if self
            .right_preset_id
            .as_ref()
            .is_some_and(|s| s.trim().is_empty())
        {
            self.right_preset_id = None;
        }
        if let Some(ref mut arr) = self.right_custom_params {
            for v in arr.iter_mut() {
                *v = fin0(*v).clamp(0.0, 1.0);
            }
        }
        self.favorites.retain(|s| !s.is_empty());
        self.favorites.sort();
        self.favorites.dedup();
        for vals in self.per_preset_params.values_mut() {
            for v in vals.iter_mut() {
                *v = fin0(*v).clamp(0.0, 1.0);
            }
        }
        for slot in self.scenes.iter_mut().flatten() {
            slot.sanitize();
        }
    }

    /// Serializes strictly visual preferences into deterministic pretty-printed JSON.
    pub fn to_json_pretty(&self) -> String {
        let mut out = String::with_capacity(1024);
        out.push_str("{\n");
        out.push_str("  \"last_preset_id\": ");
        write_json_string(&mut out, &self.last_preset_id);
        out.push_str(",\n");
        out.push_str("  \"last_plinth_kind\": ");
        write_json_string(&mut out, plinth_to_str(self.last_plinth_kind));
        out.push_str(",\n");
        out.push_str("  \"presentation_mode\": ");
        write_json_string(&mut out, self.presentation_mode.slug());
        out.push_str(",\n");
        out.push_str("  \"top_bar_pinned\": ");
        out.push_str(if self.top_bar_pinned { "true" } else { "false" });
        out.push_str(",\n");
        out.push_str("  \"input_gain_db\": ");
        write_json_f32(&mut out, fin0(self.input_gain_db).clamp(-12.0, 24.0));
        out.push_str(",\n");
        out.push_str("  \"dual_bay_enabled\": ");
        out.push_str(if self.dual_bay_enabled { "true" } else { "false" });
        out.push_str(",\n");
        out.push_str("  \"right_preset_id\": ");
        if let Some(ref rid) = self.right_preset_id {
            if !rid.trim().is_empty() {
                write_json_string(&mut out, rid);
            } else {
                out.push_str("null");
            }
        } else {
            out.push_str("null");
        }
        out.push_str(",\n");
        out.push_str("  \"right_presentation_mode\": ");
        if let Some(mode) = self.right_presentation_mode {
            write_json_string(&mut out, mode.slug());
        } else {
            out.push_str("null");
        }
        out.push_str(",\n");
        out.push_str("  \"right_custom_params\": ");
        if let Some(arr) = self.right_custom_params {
            out.push('[');
            for (j, &v) in arr.iter().enumerate() {
                if j > 0 {
                    out.push_str(", ");
                }
                write_json_f32(&mut out, fin0(v).clamp(0.0, 1.0));
            }
            out.push(']');
        } else {
            out.push_str("null");
        }
        out.push_str(",\n");

        out.push_str("  \"favorites\": [");
        let mut favs = self.favorites.clone();
        favs.sort();
        favs.dedup();
        for (i, fav) in favs.iter().enumerate() {
            if i > 0 {
                out.push_str(", ");
            }
            write_json_string(&mut out, fav);
        }
        out.push_str("],\n");

        out.push_str("  \"per_preset_params\": {");
        if !self.per_preset_params.is_empty() {
            out.push('\n');
            let len = self.per_preset_params.len();
            for (i, (k, vals)) in self.per_preset_params.iter().enumerate() {
                out.push_str("    ");
                write_json_string(&mut out, k);
                out.push_str(": [");
                for (j, &v) in vals.iter().enumerate() {
                    if j > 0 {
                        out.push_str(", ");
                    }
                    write_json_f32(&mut out, fin0(v).clamp(0.0, 1.0));
                }
                out.push(']');
                if i + 1 < len {
                    out.push(',');
                }
                out.push('\n');
            }
            out.push_str("  ");
        }
        out.push_str("},\n");

        out.push_str("  \"scenes\": [\n");
        for (i, maybe_slot) in self.scenes.iter().enumerate() {
            out.push_str("    ");
            if let Some(slot) = maybe_slot {
                let mut clean = slot.clone();
                clean.sanitize();
                out.push_str("{\n");
                out.push_str("      \"name\": ");
                write_json_string(&mut out, &clean.name);
                out.push_str(",\n      \"preset_id\": ");
                write_json_string(&mut out, &clean.preset_id);
                out.push_str(",\n      \"plinth_kind\": ");
                write_json_string(&mut out, plinth_to_str(clean.plinth_kind));
                out.push_str(",\n      \"custom_params\": [");
                for (j, &p) in clean.custom_params.iter().enumerate() {
                    if j > 0 {
                        out.push_str(", ");
                    }
                    write_json_f32(&mut out, p);
                }
                out.push_str("],\n      \"camera_yaw_rad\": ");
                write_json_f32(&mut out, clean.camera_yaw_rad);
                out.push_str(",\n      \"camera_pitch_rad\": ");
                write_json_f32(&mut out, clean.camera_pitch_rad);
                out.push_str(",\n      \"camera_distance\": ");
                write_json_f32(&mut out, clean.camera_distance);
                out.push_str(",\n      \"ghost_ref_mode\": ");
                write_json_string(&mut out, ghost_ref_to_str(clean.ghost_ref_mode));
                out.push_str("\n    }");
            } else {
                out.push_str("null");
            }
            if i + 1 < STUDIO_SCENE_SLOT_COUNT {
                out.push(',');
            }
            out.push('\n');
        }
        out.push_str("  ]\n");
        out.push_str("}\n");
        out
    }

    /// Parses visual preferences from JSON, ignoring any unknown keys (including any
    /// injected DSP/EQ fields so visual config can never alter audio bypass state).
    pub fn from_json_str(src: &str) -> Result<Self, String> {
        let mut parser = JsonParser::new(src);
        let root = parser.parse_value()?;
        parser.skip_ws();
        if !parser.is_eof() {
            return Err("unexpected trailing characters in sonora-studio.json".into());
        }
        let JsonValue::Object(map) = root else {
            return Err("root of sonora-studio.json must be a JSON object".into());
        };

        let mut cfg = Self::default();
        if let Some(JsonValue::String(s)) = map.get("last_preset_id") {
            if !s.is_empty() {
                cfg.last_preset_id = s.clone();
            }
        }
        if let Some(JsonValue::String(s)) = map.get("last_plinth_kind") {
            cfg.last_plinth_kind = plinth_from_str(s);
        }
        if let Some(JsonValue::String(s)) = map.get("presentation_mode") {
            if let Some(mode) = PresentationMode::from_slug(s) {
                cfg.presentation_mode = mode;
            }
        }
        if let Some(JsonValue::Bool(b)) = map.get("top_bar_pinned") {
            cfg.top_bar_pinned = *b;
        }
        if let Some(JsonValue::Number(n)) = map.get("input_gain_db") {
            cfg.input_gain_db = fin0(*n as f32).clamp(-12.0, 24.0);
        }
        if let Some(JsonValue::Bool(b)) = map.get("dual_bay_enabled") {
            cfg.dual_bay_enabled = *b;
        }
        if let Some(JsonValue::String(s)) = map.get("right_preset_id") {
            if !s.trim().is_empty() {
                cfg.right_preset_id = Some(s.clone());
            }
        }
        if let Some(JsonValue::String(s)) = map.get("right_presentation_mode") {
            cfg.right_presentation_mode = PresentationMode::from_slug(s);
        }
        if let Some(JsonValue::Array(arr)) = map.get("right_custom_params") {
            let mut p = [0.5_f32; 3];
            for (idx, dst) in p.iter_mut().enumerate() {
                if let Some(JsonValue::Number(n)) = arr.get(idx) {
                    *dst = fin0(*n as f32).clamp(0.0, 1.0);
                }
            }
            cfg.right_custom_params = Some(p);
        }
        if let Some(JsonValue::Array(arr)) = map.get("favorites") {
            for item in arr {
                if let JsonValue::String(s) = item {
                    if !s.is_empty() {
                        cfg.favorites.push(s.clone());
                    }
                }
            }
        }
        if let Some(JsonValue::Object(params_map)) = map.get("per_preset_params") {
            for (k, v) in params_map {
                if let JsonValue::Array(arr) = v {
                    let mut p = [0.5_f32; 3];
                    for (idx, dst) in p.iter_mut().enumerate() {
                        if let Some(JsonValue::Number(n)) = arr.get(idx) {
                            *dst = fin0(*n as f32).clamp(0.0, 1.0);
                        }
                    }
                    cfg.per_preset_params.insert(k.clone(), p);
                }
            }
        }
        if let Some(JsonValue::Array(arr)) = map.get("scenes") {
            for (idx, item) in arr.iter().take(STUDIO_SCENE_SLOT_COUNT).enumerate() {
                match item {
                    JsonValue::Null => cfg.scenes[idx] = None,
                    JsonValue::Object(sm) => {
                        let name = match sm.get("name") {
                            Some(JsonValue::String(s)) if !s.is_empty() => s.clone(),
                            _ => format!("SCENE {:02}", idx + 1),
                        };
                        let preset_id = match sm.get("preset_id") {
                            Some(JsonValue::String(s)) if !s.is_empty() => s.clone(),
                            _ => continue,
                        };
                        let plinth_kind = match sm.get("plinth_kind") {
                            Some(JsonValue::String(s)) => plinth_from_str(s),
                            _ => StudioPlinthProfile::ObsidianSlate,
                        };
                        let mut custom_params = [0.5_f32; 3];
                        if let Some(JsonValue::Array(cp)) = sm.get("custom_params") {
                            for (j, dst) in custom_params.iter_mut().enumerate() {
                                if let Some(JsonValue::Number(n)) = cp.get(j) {
                                    *dst = fin0(*n as f32).clamp(0.0, 1.0);
                                }
                            }
                        }
                        let camera_yaw_rad = match sm.get("camera_yaw_rad") {
                            Some(JsonValue::Number(n)) => fin0(*n as f32),
                            _ => 0.0,
                        };
                        let camera_pitch_rad = match sm.get("camera_pitch_rad") {
                            Some(JsonValue::Number(n)) => fin0(*n as f32),
                            _ => -12.0_f32.to_radians(),
                        };
                        let camera_distance = match sm.get("camera_distance") {
                            Some(JsonValue::Number(n)) => fin0(*n as f32),
                            _ => 0.92,
                        };
                        let ghost_ref_mode = match sm.get("ghost_ref_mode") {
                            Some(JsonValue::String(s)) => ghost_ref_from_str(s),
                            _ => GhostReferenceMode::Off,
                        };
                        let mut slot = StudioSceneSlot {
                            name,
                            preset_id,
                            plinth_kind,
                            custom_params,
                            camera_yaw_rad,
                            camera_pitch_rad,
                            camera_distance,
                            ghost_ref_mode,
                        };
                        slot.sanitize();
                        cfg.scenes[idx] = Some(slot);
                    }
                    _ => {}
                }
            }
        }
        cfg.sanitize_in_place();
        Ok(cfg)
    }

    /// Writes `sonora-studio.json` atomically via a unique sibling temporary file + `sync_all` + rename.
    pub fn save_atomic_to_path(&self, path: &Path) -> Result<(), String> {
        let parent = path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or_else(|| Path::new("."));
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("create_dir_all {}: {e}", parent.display()))?;

        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("sonora-studio.json");
        let seq = TMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed);
        let tmp_name = format!(".{file_name}.tmp.{}.{seq}", std::process::id());
        let tmp_path = parent.join(tmp_name);

        let payload = self.to_json_pretty();
        let write_res = (|| -> Result<(), String> {
            let mut file = std::fs::File::create(&tmp_path)
                .map_err(|e| format!("create temp config {}: {e}", tmp_path.display()))?;
            file.write_all(payload.as_bytes())
                .map_err(|e| format!("write temp config {}: {e}", tmp_path.display()))?;
            file.sync_all()
                .map_err(|e| format!("sync temp config {}: {e}", tmp_path.display()))?;
            Ok(())
        })();
        if let Err(err) = write_res {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(err);
        }

        if let Err(first_err) = std::fs::rename(&tmp_path, path) {
            // On Windows, renaming over an existing file can fail; retry once after removing target.
            if cfg!(windows) && path.exists() {
                let _ = std::fs::remove_file(path);
                if let Err(second_err) = std::fs::rename(&tmp_path, path) {
                    let _ = std::fs::remove_file(&tmp_path);
                    return Err(format!("rename {} -> {}: {second_err}", tmp_path.display(), path.display()));
                }
            } else {
                let _ = std::fs::remove_file(&tmp_path);
                return Err(format!("rename {} -> {}: {first_err}", tmp_path.display(), path.display()));
            }
        }
        Ok(())
    }

    pub fn load_from_path(path: &Path) -> Result<Self, String> {
        let raw = std::fs::read_to_string(path)
            .map_err(|e| format!("read config {}: {e}", path.display()))?;
        Self::from_json_str(&raw)
    }
}

fn write_json_f32(out: &mut String, val: f32) {
    let clean = fin0(val);
    let normalized = if clean == 0.0 { 0.0 } else { clean };
    out.push_str(&format!("{normalized:.6}"));
}

fn write_json_string(out: &mut String, s: &str) {
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

#[derive(Debug)]
enum JsonValue {
    Null,
    Bool(bool),
    Number(f64),
    String(String),
    Array(Vec<JsonValue>),
    Object(BTreeMap<String, JsonValue>),
}

struct JsonParser<'a> {
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> JsonParser<'a> {
    fn new(src: &'a str) -> Self {
        Self {
            bytes: src.as_bytes(),
            pos: 0,
        }
    }

    fn is_eof(&self) -> bool {
        self.pos >= self.bytes.len()
    }

    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.pos).copied()
    }

    fn next_byte(&mut self) -> Option<u8> {
        let b = self.peek()?;
        self.pos += 1;
        Some(b)
    }

    fn skip_ws(&mut self) {
        while let Some(b) = self.peek() {
            if matches!(b, b' ' | b'\t' | b'\r' | b'\n') {
                self.pos += 1;
            } else {
                break;
            }
        }
    }

    fn expect_literal(&mut self, lit: &[u8]) -> Result<(), String> {
        if self.bytes[self.pos..].starts_with(lit) {
            self.pos += lit.len();
            Ok(())
        } else {
            Err(format!("invalid JSON literal at byte {}", self.pos))
        }
    }

    fn parse_value(&mut self) -> Result<JsonValue, String> {
        self.skip_ws();
        match self.peek() {
            Some(b'{') => self.parse_object(),
            Some(b'[') => self.parse_array(),
            Some(b'"') => self.parse_string().map(JsonValue::String),
            Some(b't') => {
                self.expect_literal(b"true")?;
                Ok(JsonValue::Bool(true))
            }
            Some(b'f') => {
                self.expect_literal(b"false")?;
                Ok(JsonValue::Bool(false))
            }
            Some(b'n') => {
                self.expect_literal(b"null")?;
                Ok(JsonValue::Null)
            }
            Some(b'-' | b'0'..=b'9') => self.parse_number().map(JsonValue::Number),
            Some(b) => Err(format!("unexpected JSON token '{}' at byte {}", b as char, self.pos)),
            None => Err("unexpected EOF in JSON".into()),
        }
    }

    fn parse_object(&mut self) -> Result<JsonValue, String> {
        self.pos += 1; // '{'
        let mut map = BTreeMap::new();
        self.skip_ws();
        if self.peek() == Some(b'}') {
            self.pos += 1;
            return Ok(JsonValue::Object(map));
        }
        loop {
            self.skip_ws();
            if self.peek() != Some(b'"') {
                return Err(format!("expected string key at byte {}", self.pos));
            }
            let key = self.parse_string()?;
            self.skip_ws();
            if self.next_byte() != Some(b':') {
                return Err(format!("expected ':' at byte {}", self.pos));
            }
            let val = self.parse_value()?;
            map.insert(key, val);
            self.skip_ws();
            match self.next_byte() {
                Some(b',') => continue,
                Some(b'}') => return Ok(JsonValue::Object(map)),
                _ => return Err(format!("expected ',' or '}}' at byte {}", self.pos)),
            }
        }
    }

    fn parse_array(&mut self) -> Result<JsonValue, String> {
        self.pos += 1; // '['
        let mut items = Vec::new();
        self.skip_ws();
        if self.peek() == Some(b']') {
            self.pos += 1;
            return Ok(JsonValue::Array(items));
        }
        loop {
            let val = self.parse_value()?;
            items.push(val);
            self.skip_ws();
            match self.next_byte() {
                Some(b',') => continue,
                Some(b']') => return Ok(JsonValue::Array(items)),
                _ => return Err(format!("expected ',' or ']' at byte {}", self.pos)),
            }
        }
    }

    fn parse_hex4(&mut self) -> Result<u16, String> {
        let mut val = 0u16;
        for _ in 0..4 {
            let b = self.next_byte().ok_or("unterminated unicode escape")?;
            let digit = match b {
                b'0'..=b'9' => (b - b'0') as u16,
                b'a'..=b'f' => (b - b'a' + 10) as u16,
                b'A'..=b'F' => (b - b'A' + 10) as u16,
                _ => return Err("invalid hex digit in unicode escape".into()),
            };
            val = (val << 4) | digit;
        }
        Ok(val)
    }

    fn parse_string(&mut self) -> Result<String, String> {
        self.pos += 1; // '"'
        let mut out = String::new();
        let mut start = self.pos;
        while let Some(&b) = self.bytes.get(self.pos) {
            if b == b'"' {
                let seg = std::str::from_utf8(&self.bytes[start..self.pos])
                    .map_err(|_| "invalid UTF-8 in JSON string")?;
                out.push_str(seg);
                self.pos += 1;
                return Ok(out);
            } else if b == b'\\' {
                let seg = std::str::from_utf8(&self.bytes[start..self.pos])
                    .map_err(|_| "invalid UTF-8 in JSON string")?;
                out.push_str(seg);
                self.pos += 1;
                let esc = self.next_byte().ok_or("unterminated JSON escape")?;
                match esc {
                    b'"' => out.push('"'),
                    b'\\' => out.push('\\'),
                    b'/' => out.push('/'),
                    b'b' => out.push('\x08'),
                    b'f' => out.push('\x0c'),
                    b'n' => out.push('\n'),
                    b'r' => out.push('\r'),
                    b't' => out.push('\t'),
                    b'u' => {
                        let code = self.parse_hex4()?;
                        if (0xD800..=0xDBFF).contains(&code)
                            && self.bytes[self.pos..].starts_with(b"\\u")
                        {
                            self.pos += 2;
                            let low = self.parse_hex4()?;
                            if (0xDC00..=0xDFFF).contains(&low) {
                                let cp = 0x10000
                                    + (((code as u32 - 0xD800) << 10) | (low as u32 - 0xDC00));
                                if let Some(ch) = char::from_u32(cp) {
                                    out.push(ch);
                                }
                            }
                        } else if let Some(ch) = char::from_u32(code as u32) {
                            out.push(ch);
                        }
                    }
                    _ => return Err(format!("invalid escape '\\{}' in JSON string", esc as char)),
                }
                start = self.pos;
            } else {
                self.pos += 1;
            }
        }
        Err("unterminated JSON string".into())
    }

    fn parse_number(&mut self) -> Result<f64, String> {
        let start = self.pos;
        if self.peek() == Some(b'-') {
            self.pos += 1;
        }
        let mut has_digits = false;
        while let Some(b'0'..=b'9') = self.peek() {
            has_digits = true;
            self.pos += 1;
        }
        if !has_digits {
            return Err(format!("invalid JSON number at byte {start}"));
        }
        if self.peek() == Some(b'.') {
            self.pos += 1;
            while let Some(b'0'..=b'9') = self.peek() {
                self.pos += 1;
            }
        }
        if matches!(self.peek(), Some(b'e' | b'E')) {
            self.pos += 1;
            if matches!(self.peek(), Some(b'+' | b'-')) {
                self.pos += 1;
            }
            while let Some(b'0'..=b'9') = self.peek() {
                self.pos += 1;
            }
        }
        let s = std::str::from_utf8(&self.bytes[start..self.pos])
            .map_err(|_| "invalid UTF-8 in JSON number")?;
        let num = s
            .parse::<f64>()
            .map_err(|e| format!("invalid JSON float '{s}': {e}"))?;
        if num.is_finite() {
            Ok(num)
        } else {
            Ok(0.0)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::DspChainState;

    #[test]
    fn studio_scene_slot_and_config_round_trip_and_sanitize() {
        let mut cfg = StudioVisualConfig::default();
        cfg.last_preset_id = "sansui-se9-servo".to_string();
        cfg.last_plinth_kind = StudioPlinthProfile::KissatenWalnut;
        cfg.presentation_mode = PresentationMode::FrontFaceplate2D;
        cfg.top_bar_pinned = false;
        cfg.input_gain_db = 9.5;
        assert!(cfg.toggle_favorite("car-sony-mobile-es"));
        assert!(cfg.toggle_favorite("sansui-se9-servo"));
        assert!(cfg.is_favorite("sansui-se9-servo"));
        assert!(!cfg.toggle_favorite("sansui-se9-servo"));
        assert!(!cfg.is_favorite("sansui-se9-servo"));
        assert!(cfg.toggle_favorite("car-jvc-kameleon"));

        cfg.set_preset_params("car-sony-mobile-es", [f32::NAN, 1.8, -0.3]);
        assert_eq!(cfg.preset_params("car-sony-mobile-es"), Some([0.0, 1.0, 0.0]));

        cfg.scenes[0] = Some(StudioSceneSlot {
            name: "Walnut \"Hero\" ES".to_string(),
            preset_id: "car-sony-mobile-es".to_string(),
            plinth_kind: StudioPlinthProfile::CleanroomTitanium,
            custom_params: [0.25, 0.5, 0.875],
            camera_yaw_rad: 0.42,
            camera_pitch_rad: -0.24,
            camera_distance: 0.78,
            ghost_ref_mode: GhostReferenceMode::AnalogTape15Ips,
        });
        cfg.scenes[7] = Some(StudioSceneSlot {
            name: "Midnight Void".to_string(),
            preset_id: "car-jvc-kameleon".to_string(),
            plinth_kind: StudioPlinthProfile::OledMidnightVoid,
            custom_params: [f32::INFINITY, 0.125, 2.0],
            camera_yaw_rad: -0.31,
            camera_pitch_rad: -99.0,
            camera_distance: -5.0,
            ghost_ref_mode: GhostReferenceMode::CapturedLiveTrack,
        });

        let json = cfg.to_json_pretty();
        assert!(!json.contains("dsp_bypass"));
        assert!(!json.contains("graphic_eq"));

        let decoded = StudioVisualConfig::from_json_str(&json).expect("valid JSON");
        assert_eq!(decoded.last_preset_id, "sansui-se9-servo");
        assert_eq!(decoded.last_plinth_kind, StudioPlinthProfile::KissatenWalnut);
        assert_eq!(decoded.presentation_mode, PresentationMode::FrontFaceplate2D);
        assert!(!decoded.top_bar_pinned);
        assert!((decoded.input_gain_db - 9.5).abs() < 1.0e-5);
        assert_eq!(
            decoded.favorites,
            vec!["car-jvc-kameleon".to_string(), "car-sony-mobile-es".to_string()]
        );
        assert_eq!(
            decoded.scenes[0].as_ref().unwrap().name,
            "Walnut \"Hero\" ES"
        );
        assert_eq!(
            decoded.scenes[0].as_ref().unwrap().ghost_ref_mode,
            GhostReferenceMode::AnalogTape15Ips
        );
        let s7 = decoded.scenes[7].as_ref().unwrap();
        assert_eq!(s7.custom_params, [0.0, 0.125, 1.0]);
        assert!(s7.camera_pitch_rad >= -89.0_f32.to_radians() - 1.0e-5);
        assert_eq!(s7.camera_distance, 0.92);
        assert!(decoded.scenes[1..7].iter().all(|s| s.is_none()));
    }

    #[test]
    fn atomic_save_and_load_in_temp_dir_leaves_no_temp_files() {
        let dir = std::env::temp_dir().join(format!(
            "sonora_studio_cfg_test_{}_{}",
            std::process::id(),
            TMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        let path = dir.join("sonora-studio.json");

        let mut cfg = StudioVisualConfig::default();
        cfg.last_preset_id = "car-jvc-kameleon".into();
        cfg.toggle_favorite("hw-ta-e2000");
        cfg.save_atomic_to_path(&path).expect("atomic save 1");

        cfg.last_preset_id = "car-sony-mobile-es".into();
        cfg.save_atomic_to_path(&path).expect("atomic overwrite");

        let loaded = StudioVisualConfig::load_from_path(&path).expect("load back");
        assert_eq!(loaded.last_preset_id, "car-sony-mobile-es");
        assert!(loaded.is_favorite("hw-ta-e2000"));

        let entries: Vec<_> = std::fs::read_dir(&dir)
            .expect("read_dir")
            .filter_map(|e| e.ok())
            .collect();
        assert_eq!(entries.len(), 1, "expected zero leftover temp files");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn injected_dsp_fields_are_ignored_and_cold_boot_stays_source_direct_dry() {
        let malicious = r#"{
            "last_preset_id": "car-sony-mobile-es",
            "last_plinth_kind": "cleanroom_titanium",
            "dsp_bypass": false,
            "reverb_wet": 0.95,
            "graphic_eq_db": [12, 12, 12, 12, 12, 12, 12, 12, 12, 12],
            "favorites": ["car-sony-mobile-es"],
            "scenes": []
        }"#;
        let cfg = StudioVisualConfig::from_json_str(malicious).expect("parse ignoring unknown keys");
        assert_eq!(cfg.last_preset_id, "car-sony-mobile-es");
        assert_eq!(cfg.presentation_mode, PresentationMode::BareSpectrum);
        assert!(cfg.top_bar_pinned);
        assert_eq!(cfg.input_gain_db, 0.0);
        let dsp = DspChainState::cold_boot_from_session(None);
        assert!(dsp.dsp_bypass);
        assert!(dsp.is_source_direct_dry());
        assert_eq!(dsp.operating_label(), "SOURCE DIRECT (DRY)");
    }

    #[test]
    fn studio_config_roundtrips_dual_bay_and_loads_legacy_json_cleanly() {
        let mut cfg = StudioVisualConfig::default();
        cfg.dual_bay_enabled = true;
        cfg.right_preset_id = Some("hw-ta-n77".to_string());
        cfg.right_presentation_mode = Some(PresentationMode::FrontFaceplate2D);
        cfg.right_custom_params = Some([f32::NAN, 0.75, 2.5]);
        cfg.sanitize_in_place();
        assert_eq!(cfg.right_custom_params, Some([0.0, 0.75, 1.0]));

        let json = cfg.to_json_pretty();
        let decoded = StudioVisualConfig::from_json_str(&json).expect("roundtrip Dual-Bay JSON");
        assert!(decoded.dual_bay_enabled);
        assert_eq!(decoded.right_preset_id.as_deref(), Some("hw-ta-n77"));
        assert_eq!(
            decoded.right_presentation_mode,
            Some(PresentationMode::FrontFaceplate2D)
        );
        assert_eq!(decoded.right_custom_params, Some([0.0, 0.75, 1.0]));

        let legacy_json = r#"{
            "last_preset_id": "hw-ta-e2000",
            "last_plinth_kind": "obsidian_slate",
            "presentation_mode": "faceplate2d",
            "top_bar_pinned": false,
            "input_gain_db": 0.0,
            "favorites": [],
            "per_preset_params": {},
            "scenes": []
        }"#;
        let legacy =
            StudioVisualConfig::from_json_str(legacy_json).expect("parse legacy JSON cleanly");
        assert!(!legacy.dual_bay_enabled);
        assert_eq!(legacy.right_preset_id, None);
        assert_eq!(legacy.right_presentation_mode, None);
        assert_eq!(legacy.right_custom_params, None);
    }
}

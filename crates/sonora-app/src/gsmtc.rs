use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;
#[cfg(any(target_os = "windows", test))]
use std::thread;
use std::time::Duration;

use sonora_core::{format_artist_title_hardware, NowPlayingSlot};

pub const GSMTC_POLL_INTERVAL: Duration = Duration::from_millis(1500);

/// Writes sanitized `ARTIST - TITLE` bytes into the lock-free `NowPlayingSlot` while playing,
/// or clears the slot whenever playback is paused, stopped, or unavailable.
pub fn apply_session_update(slot: &NowPlayingSlot, is_playing: bool, artist: &str, title: &str) {
    if !is_playing {
        slot.clear();
        return;
    }
    let (bytes, len) = format_artist_title_hardware(artist, title);
    if len == 0 {
        slot.clear();
    } else {
        slot.write(bytes, len);
    }
}

/// Non-blocking Windows 11 Global System Media Transport Controls (GSMTC) background reader.
///
/// Decoupled from both the audio worker and the render loop: polls at 1.5 s intervals on its
/// own thread, writes sanitized uppercase ASCII labels into a wait-free seqlock `NowPlayingSlot`,
/// and shuts down cleanly on `Drop`.
pub struct GsmtcMetadataReader {
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
    slot: Arc<NowPlayingSlot>,
}

impl GsmtcMetadataReader {
    /// Spawns the background GSMTC polling thread on Windows, or stays idle with an empty
    /// slot on non-Windows hosts so cross-platform builds stay clean and zero-overhead.
    pub fn spawn(slot: Arc<NowPlayingSlot>) -> Self {
        let stop = Arc::new(AtomicBool::new(false));
        #[cfg(target_os = "windows")]
        let handle = {
            let stop_bg = Arc::clone(&stop);
            let slot_bg = Arc::clone(&slot);
            thread::Builder::new()
                .name("sonora-gsmtc".to_string())
                .spawn(move || windows_impl::poll_loop(stop_bg, slot_bg))
                .ok()
        };
        #[cfg(not(target_os = "windows"))]
        let handle = {
            slot.clear();
            None
        };
        Self { stop, handle, slot }
    }

    #[cfg(test)]
    fn spawn_with_poller<F>(slot: Arc<NowPlayingSlot>, interval: Duration, mut poller: F) -> Self
    where
        F: FnMut(&NowPlayingSlot) + Send + 'static,
    {
        let stop = Arc::new(AtomicBool::new(false));
        let stop_bg = Arc::clone(&stop);
        let slot_bg = Arc::clone(&slot);
        let handle = thread::Builder::new()
            .name("sonora-gsmtc-test".to_string())
            .spawn(move || {
                while !stop_bg.load(Ordering::Acquire) {
                    poller(&slot_bg);
                    if stop_bg.load(Ordering::Acquire) {
                        break;
                    }
                    thread::park_timeout(interval);
                }
            })
            .ok();
        Self { stop, handle, slot }
    }

    pub fn slot(&self) -> &Arc<NowPlayingSlot> {
        &self.slot
    }

    pub fn stop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(h) = self.handle.take() {
            h.thread().unpark();
            let _ = h.join();
        }
    }
}

impl Drop for GsmtcMetadataReader {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(target_os = "windows")]
mod windows_impl {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use std::thread;

    use sonora_core::NowPlayingSlot;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };
    use windows::Win32::Foundation::RPC_E_CHANGED_MODE;
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};

    use super::{apply_session_update, GSMTC_POLL_INTERVAL};

    struct ComGuard {
        should_uninit: bool,
    }

    impl ComGuard {
        fn init_mta() -> Option<Self> {
            // SAFETY: Thread-local COM init; handles already-initialized STA/MTA cleanly.
            let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            if hr.is_ok() {
                Some(Self {
                    should_uninit: true,
                })
            } else if hr == RPC_E_CHANGED_MODE {
                Some(Self {
                    should_uninit: false,
                })
            } else {
                None
            }
        }
    }

    impl Drop for ComGuard {
        fn drop(&mut self) {
            if self.should_uninit {
                unsafe { CoUninitialize() };
            }
        }
    }

    fn poll_once(mgr: &GlobalSystemMediaTransportControlsSessionManager, slot: &NowPlayingSlot) {
        let Ok(session) = mgr.GetCurrentSession() else {
            slot.clear();
            return;
        };
        let Ok(info) = session.GetPlaybackInfo() else {
            slot.clear();
            return;
        };
        let Ok(status) = info.PlaybackStatus() else {
            slot.clear();
            return;
        };
        if status != GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing {
            slot.clear();
            return;
        }
        let Ok(props_op) = session.TryGetMediaPropertiesAsync() else {
            slot.clear();
            return;
        };
        let Ok(props) = props_op.join() else {
            slot.clear();
            return;
        };
        let artist = props.Artist().map(|s| s.to_string_lossy()).unwrap_or_default();
        let title = props.Title().map(|s| s.to_string_lossy()).unwrap_or_default();
        apply_session_update(slot, true, &artist, &title);
    }

    pub(super) fn poll_loop(stop: Arc<AtomicBool>, slot: Arc<NowPlayingSlot>) {
        let Some(_com) = ComGuard::init_mta() else {
            slot.clear();
            return;
        };
        let mut mgr: Option<GlobalSystemMediaTransportControlsSessionManager> = None;
        while !stop.load(Ordering::Acquire) {
            if mgr.is_none() {
                mgr = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
                    .ok()
                    .and_then(|op| op.join().ok());
            }
            if let Some(m) = mgr.as_ref() {
                poll_once(m, &slot);
            } else {
                slot.clear();
            }
            if stop.load(Ordering::Acquire) {
                break;
            }
            thread::park_timeout(GSMTC_POLL_INTERVAL);
        }
        slot.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    fn read_str(slot: &NowPlayingSlot) -> String {
        let (b, n) = slot.read();
        std::str::from_utf8(&b[..n as usize]).unwrap().to_string()
    }

    #[test]
    fn gsmtc_session_updates_sanitize_and_clear_on_pause() {
        let slot = NowPlayingSlot::new();
        apply_session_update(&slot, true, "Daft Punk", "Aerodynamic");
        assert_eq!(read_str(&slot), "DAFT PUNK - AERODYNAMIC");

        apply_session_update(&slot, true, "Björk", "Jóga — Remastered");
        assert_eq!(read_str(&slot), "BJORK - JOGA - REMASTERED");

        apply_session_update(&slot, false, "Daft Punk", "Aerodynamic");
        assert_eq!(read_str(&slot), "");

        apply_session_update(&slot, true, "   ", "");
        assert_eq!(read_str(&slot), "");
    }

    #[test]
    fn gsmtc_reader_polls_and_stops_cleanly_on_drop() {
        let slot = Arc::new(NowPlayingSlot::new());
        let calls = Arc::new(AtomicUsize::new(0));
        let calls_bg = Arc::clone(&calls);

        let mut reader = GsmtcMetadataReader::spawn_with_poller(
            Arc::clone(&slot),
            Duration::from_millis(25),
            move |s| {
                let n = calls_bg.fetch_add(1, Ordering::AcqRel);
                if n == 0 {
                    apply_session_update(s, true, "Miles Davis", "So What");
                } else {
                    apply_session_update(s, false, "Miles Davis", "So What");
                }
            },
        );
        thread::sleep(Duration::from_millis(60));
        assert!(calls.load(Ordering::Acquire) >= 1);
        reader.stop();
        assert!(reader.handle.is_none());
        drop(reader);
    }
}

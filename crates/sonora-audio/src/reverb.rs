use std::sync::Arc;

use realfft::num_complex::Complex;
use realfft::{ComplexToReal, RealFftPlanner, RealToComplex};
use sonora_core::{fin0, fin0_f64, flush_denorm_f32, flush_denorm_f64, SoundfieldParams, SoundfieldVenue};

use crate::wav_ir::TrueStereoIr;

pub const CONVOLVER_BLOCK_SIZE: usize = 256;
pub const CONVOLVER_FFT_SIZE: usize = CONVOLVER_BLOCK_SIZE * 2; // 512
pub const CONVOLVER_BINS: usize = CONVOLVER_FFT_SIZE / 2 + 1; // 257
pub const MAX_CONVOLVER_PARTITIONS: usize = 768; // ~4.096s @ 48 kHz
const ER_DELAY_MASK: usize = 65_536 - 1; // ~1.36s @ 48 kHz
const ER_TAPS_PER_SIDE: usize = 9;

/// Pre-allocated uniform-partitioned frequency-domain IR bank (`LL, LR, RL, RR`).
/// Built off the audio thread and published lock-free via atomic bank index swap.
pub struct PartitionedIrBank {
    pub num_partitions: usize,
    pub h_ll: Vec<Complex<f32>>,
    pub h_lr: Vec<Complex<f32>>,
    pub h_rl: Vec<Complex<f32>>,
    pub h_rr: Vec<Complex<f32>>,
}

impl PartitionedIrBank {
    pub fn empty_preallocated() -> Self {
        let cap = MAX_CONVOLVER_PARTITIONS * CONVOLVER_BINS;
        Self {
            num_partitions: 0,
            h_ll: vec![Complex::new(0.0, 0.0); cap],
            h_lr: vec![Complex::new(0.0, 0.0); cap],
            h_rl: vec![Complex::new(0.0, 0.0); cap],
            h_rr: vec![Complex::new(0.0, 0.0); cap],
        }
    }

    pub fn clear(&mut self) {
        self.num_partitions = 0;
    }

    /// Loads and partitions a `TrueStereoIr` into this pre-allocated bank without reallocating.
    pub fn load_ir(&mut self, ir: &TrueStereoIr, r2c: &Arc<dyn RealToComplex<f32>>) {
        let total = ir.len();
        if total == 0 {
            self.num_partitions = 0;
            return;
        }
        let num_p = total.div_ceil(CONVOLVER_BLOCK_SIZE).min(MAX_CONVOLVER_PARTITIONS);
        let mut time_buf = [0.0_f32; CONVOLVER_FFT_SIZE];
        let mut freq_buf = [Complex::new(0.0_f32, 0.0_f32); CONVOLVER_BINS];
        let mut scratch = r2c.make_scratch_vec();

        let channels = [
            (&ir.ll, &mut self.h_ll),
            (&ir.lr, &mut self.h_lr),
            (&ir.rl, &mut self.h_rl),
            (&ir.rr, &mut self.h_rr),
        ];

        for (src, dst) in channels {
            for p in 0..num_p {
                time_buf.fill(0.0);
                let start = p * CONVOLVER_BLOCK_SIZE;
                let end = (start + CONVOLVER_BLOCK_SIZE).min(total);
                for (i, &s) in src[start..end].iter().enumerate() {
                    time_buf[i] = flush_denorm_f32(fin0(s));
                }
                let _ = r2c.process_with_scratch(&mut time_buf, &mut freq_buf, &mut scratch);
                let dst_start = p * CONVOLVER_BINS;
                for (k, &c) in freq_buf.iter().enumerate() {
                    dst[dst_start + k] = Complex::new(fin0(c.re), fin0(c.im));
                }
            }
        }
        self.num_partitions = num_p;
    }
}

/// 18-tap James Moorer 3D discrete early-reflection tapped delay network (9L + 9R)
/// with per-tap 1-pole wall-absorbency low-pass filters and lateral cross-feed.
pub struct EarlyReflectionNetwork {
    sr: f64,
    buf_l: Vec<f32>,
    buf_r: Vec<f32>,
    write_pos: usize,
    base_delays_ms_l: [f64; ER_TAPS_PER_SIDE],
    base_delays_ms_r: [f64; ER_TAPS_PER_SIDE],
    gains_l: [f64; ER_TAPS_PER_SIDE],
    gains_r: [f64; ER_TAPS_PER_SIDE],
    tap_lp_l: [f64; ER_TAPS_PER_SIDE],
    tap_lp_r: [f64; ER_TAPS_PER_SIDE],
    tap_delays_l: [usize; ER_TAPS_PER_SIDE],
    tap_delays_r: [usize; ER_TAPS_PER_SIDE],
    wall_coeff: f64,
    cross_feed: f64,
    current_level: f64,
    target_level: f64,
    slew_alpha: f64,
}

impl EarlyReflectionNetwork {
    pub fn new(sample_rate: u32) -> Self {
        let sr = sample_rate.max(8_000) as f64;
        let base_delays_ms_l = [4.3, 11.7, 17.3, 25.1, 33.9, 44.7, 57.1, 69.3, 83.9];
        let base_delays_ms_r = [6.1, 13.1, 21.7, 29.3, 39.1, 49.9, 61.7, 74.9, 89.3];
        let gains_l = [0.68, -0.58, 0.49, -0.42, 0.36, -0.30, 0.25, -0.20, 0.16];
        let gains_r = [-0.65, 0.56, -0.47, 0.40, -0.34, 0.28, -0.23, 0.19, -0.15];
        let slew_alpha = 1.0 - (-1.0 / (0.015 * sr)).exp();

        let mut er = Self {
            sr,
            buf_l: vec![0.0; ER_DELAY_MASK + 1],
            buf_r: vec![0.0; ER_DELAY_MASK + 1],
            write_pos: 0,
            base_delays_ms_l,
            base_delays_ms_r,
            gains_l,
            gains_r,
            tap_lp_l: [0.0; ER_TAPS_PER_SIDE],
            tap_lp_r: [0.0; ER_TAPS_PER_SIDE],
            tap_delays_l: [1; ER_TAPS_PER_SIDE],
            tap_delays_r: [1; ER_TAPS_PER_SIDE],
            wall_coeff: 0.3,
            cross_feed: 0.30,
            current_level: 0.0,
            target_level: 0.0,
            slew_alpha,
        };
        er.update_params(0.85, 0.28, 0.0, 0.30);
        er
    }

    pub fn update_params(&mut self, room_size: f32, wall_absorbency: f32, er_level: f32, cross_feed: f32) {
        let size = (fin0(room_size) as f64).clamp(0.2, 1.5);
        let wall = (fin0(wall_absorbency) as f64).clamp(0.0, 0.98);
        self.wall_coeff = wall * 0.85;
        self.cross_feed = (fin0(cross_feed) as f64).clamp(0.0, 0.6);
        self.target_level = (fin0(er_level) as f64).clamp(0.0, 1.0);

        for i in 0..ER_TAPS_PER_SIDE {
            let dl = ((self.base_delays_ms_l[i] * size * 0.001 * self.sr).round() as usize)
                .clamp(1, ER_DELAY_MASK - 1);
            let dr = ((self.base_delays_ms_r[i] * size * 0.001 * self.sr).round() as usize)
                .clamp(1, ER_DELAY_MASK - 1);
            self.tap_delays_l[i] = dl;
            self.tap_delays_r[i] = dr;
        }
    }

    pub fn clear(&mut self) {
        self.buf_l.fill(0.0);
        self.buf_r.fill(0.0);
        self.tap_lp_l.fill(0.0);
        self.tap_lp_r.fill(0.0);
        self.write_pos = 0;
        self.current_level = 0.0;
    }

    #[inline]
    pub fn process_sample(&mut self, in_l: f64, in_r: f64) -> (f64, f64) {
        self.current_level += self.slew_alpha * (self.target_level - self.current_level);
        self.buf_l[self.write_pos] = flush_denorm_f32(fin0_f64(in_l) as f32);
        self.buf_r[self.write_pos] = flush_denorm_f32(fin0_f64(in_r) as f32);

        let mut acc_l = 0.0_f64;
        let mut acc_r = 0.0_f64;
        let a = self.wall_coeff;
        let b = 1.0 - a;

        for i in 0..ER_TAPS_PER_SIDE {
            let idx_l = self.write_pos.wrapping_sub(self.tap_delays_l[i]) & ER_DELAY_MASK;
            let idx_r = self.write_pos.wrapping_sub(self.tap_delays_r[i]) & ER_DELAY_MASK;
            let raw_l = self.buf_l[idx_l] as f64;
            let raw_r = self.buf_r[idx_r] as f64;
            self.tap_lp_l[i] = flush_denorm_f64(b * raw_l + a * self.tap_lp_l[i]);
            self.tap_lp_r[i] = flush_denorm_f64(b * raw_r + a * self.tap_lp_r[i]);
            acc_l += self.tap_lp_l[i] * self.gains_l[i];
            acc_r += self.tap_lp_r[i] * self.gains_r[i];
        }

        self.write_pos = (self.write_pos + 1) & ER_DELAY_MASK;

        let scale = 0.34 * self.current_level;
        let out_l = (acc_l + self.cross_feed * acc_r) * scale;
        let out_r = (acc_r - self.cross_feed * acc_l) * scale;
        (fin0_f64(out_l), fin0_f64(out_r))
    }
}

/// Zero-allocation Uniform Partitioned True-Stereo FFT Convolver (OLS, B=256, N=512).
pub struct UniformPartitionedConvolver {
    r2c: Arc<dyn RealToComplex<f32>>,
    c2r: Arc<dyn ComplexToReal<f32>>,
    r2c_scratch: Vec<Complex<f32>>,
    c2r_scratch: Vec<Complex<f32>>,

    in_hist_l: [f32; CONVOLVER_FFT_SIZE],
    in_hist_r: [f32; CONVOLVER_FFT_SIZE],
    time_tmp: [f32; CONVOLVER_FFT_SIZE],
    out_fifo_l: [f32; CONVOLVER_BLOCK_SIZE],
    out_fifo_r: [f32; CONVOLVER_BLOCK_SIZE],
    overlap_l: [f32; CONVOLVER_BLOCK_SIZE],
    overlap_r: [f32; CONVOLVER_BLOCK_SIZE],
    block_pos: usize,

    fdl_l: Vec<Complex<f32>>,
    fdl_r: Vec<Complex<f32>>,
    fdl_cursor: usize,
    accum_l: [Complex<f32>; CONVOLVER_BINS],
    accum_r: [Complex<f32>; CONVOLVER_BINS],
    inv_fft_norm: f32,
}

impl UniformPartitionedConvolver {
    pub fn new() -> (Self, Arc<dyn RealToComplex<f32>>) {
        let mut planner = RealFftPlanner::<f32>::new();
        let r2c = planner.plan_fft_forward(CONVOLVER_FFT_SIZE);
        let c2r = planner.plan_fft_inverse(CONVOLVER_FFT_SIZE);
        let r2c_scratch = r2c.make_scratch_vec();
        let c2r_scratch = c2r.make_scratch_vec();
        let fdl_cap = MAX_CONVOLVER_PARTITIONS * CONVOLVER_BINS;

        let conv = Self {
            r2c: Arc::clone(&r2c),
            c2r,
            r2c_scratch,
            c2r_scratch,
            in_hist_l: [0.0; CONVOLVER_FFT_SIZE],
            in_hist_r: [0.0; CONVOLVER_FFT_SIZE],
            time_tmp: [0.0; CONVOLVER_FFT_SIZE],
            out_fifo_l: [0.0; CONVOLVER_BLOCK_SIZE],
            out_fifo_r: [0.0; CONVOLVER_BLOCK_SIZE],
            overlap_l: [0.0; CONVOLVER_BLOCK_SIZE],
            overlap_r: [0.0; CONVOLVER_BLOCK_SIZE],
            block_pos: 0,
            fdl_l: vec![Complex::new(0.0, 0.0); fdl_cap],
            fdl_r: vec![Complex::new(0.0, 0.0); fdl_cap],
            fdl_cursor: 0,
            accum_l: [Complex::new(0.0, 0.0); CONVOLVER_BINS],
            accum_r: [Complex::new(0.0, 0.0); CONVOLVER_BINS],
            inv_fft_norm: 1.0 / CONVOLVER_FFT_SIZE as f32,
        };
        (conv, r2c)
    }

    pub fn clear(&mut self) {
        self.in_hist_l.fill(0.0);
        self.in_hist_r.fill(0.0);
        self.time_tmp.fill(0.0);
        self.out_fifo_l.fill(0.0);
        self.out_fifo_r.fill(0.0);
        self.overlap_l.fill(0.0);
        self.overlap_r.fill(0.0);
        self.fdl_l.fill(Complex::new(0.0, 0.0));
        self.fdl_r.fill(Complex::new(0.0, 0.0));
        self.accum_l.fill(Complex::new(0.0, 0.0));
        self.accum_r.fill(Complex::new(0.0, 0.0));
        self.fdl_cursor = 0;
        self.block_pos = 0;
    }

    #[inline]
    pub fn process_sample(&mut self, in_l: f32, in_r: f32, bank: &PartitionedIrBank) -> (f32, f32) {
        let out_l = self.out_fifo_l[self.block_pos];
        let out_r = self.out_fifo_r[self.block_pos];

        self.in_hist_l[CONVOLVER_BLOCK_SIZE + self.block_pos] = flush_denorm_f32(fin0(in_l));
        self.in_hist_r[CONVOLVER_BLOCK_SIZE + self.block_pos] = flush_denorm_f32(fin0(in_r));
        self.block_pos += 1;

        if self.block_pos == CONVOLVER_BLOCK_SIZE {
            self.process_block(bank);
            self.block_pos = 0;
        }

        (fin0(out_l), fin0(out_r))
    }

    fn process_block(&mut self, bank: &PartitionedIrBank) {
        // Overlap-Save: forward FFT of the new block placed in [0..B] with zero-padded [B..2B],
        // paired with Overlap-Add output ring buffers for exact causal zero-phase convolution.
        self.time_tmp[..CONVOLVER_BLOCK_SIZE]
            .copy_from_slice(&self.in_hist_l[CONVOLVER_BLOCK_SIZE..]);
        self.time_tmp[CONVOLVER_BLOCK_SIZE..].fill(0.0);
        let slot_off = self.fdl_cursor * CONVOLVER_BINS;
        let _ = self.r2c.process_with_scratch(
            &mut self.time_tmp,
            &mut self.fdl_l[slot_off..slot_off + CONVOLVER_BINS],
            &mut self.r2c_scratch,
        );

        self.time_tmp[..CONVOLVER_BLOCK_SIZE]
            .copy_from_slice(&self.in_hist_r[CONVOLVER_BLOCK_SIZE..]);
        self.time_tmp[CONVOLVER_BLOCK_SIZE..].fill(0.0);
        let _ = self.r2c.process_with_scratch(
            &mut self.time_tmp,
            &mut self.fdl_r[slot_off..slot_off + CONVOLVER_BINS],
            &mut self.r2c_scratch,
        );

        // Advance input history window.
        self.in_hist_l.copy_within(CONVOLVER_BLOCK_SIZE.., 0);
        self.in_hist_r.copy_within(CONVOLVER_BLOCK_SIZE.., 0);

        let num_p = bank.num_partitions.min(MAX_CONVOLVER_PARTITIONS);
        if num_p == 0 {
            self.out_fifo_l.fill(0.0);
            self.out_fifo_r.fill(0.0);
            self.overlap_l.fill(0.0);
            self.overlap_r.fill(0.0);
            self.fdl_cursor = if self.fdl_cursor == 0 {
                MAX_CONVOLVER_PARTITIONS - 1
            } else {
                self.fdl_cursor - 1
            };
            return;
        }

        self.accum_l.fill(Complex::new(0.0, 0.0));
        self.accum_r.fill(Complex::new(0.0, 0.0));

        for p in 0..num_p {
            let fdl_slot = (self.fdl_cursor + p) % MAX_CONVOLVER_PARTITIONS;
            let x_off = fdl_slot * CONVOLVER_BINS;
            let h_off = p * CONVOLVER_BINS;
            let xl = &self.fdl_l[x_off..x_off + CONVOLVER_BINS];
            let xr = &self.fdl_r[x_off..x_off + CONVOLVER_BINS];
            let hll = &bank.h_ll[h_off..h_off + CONVOLVER_BINS];
            let hlr = &bank.h_lr[h_off..h_off + CONVOLVER_BINS];
            let hrl = &bank.h_rl[h_off..h_off + CONVOLVER_BINS];
            let hrr = &bank.h_rr[h_off..h_off + CONVOLVER_BINS];

            for k in 0..CONVOLVER_BINS {
                let a = xl[k];
                let b = xr[k];
                let ll = hll[k];
                let lr = hlr[k];
                let rl = hrl[k];
                let rr = hrr[k];

                self.accum_l[k].re += a.re * ll.re - a.im * ll.im + b.re * rl.re - b.im * rl.im;
                self.accum_l[k].im += a.re * ll.im + a.im * ll.re + b.re * rl.im + b.im * rl.re;
                self.accum_r[k].re += a.re * lr.re - a.im * lr.im + b.re * rr.re - b.im * rr.im;
                self.accum_r[k].im += a.re * lr.im + a.im * lr.re + b.re * rr.im + b.im * rr.re;
            }
        }

        // Enforce real DC/Nyquist imaginary components to 0.0 for strict realfft invariants.
        self.accum_l[0].im = 0.0;
        self.accum_l[CONVOLVER_BINS - 1].im = 0.0;
        self.accum_r[0].im = 0.0;
        self.accum_r[CONVOLVER_BINS - 1].im = 0.0;

        let norm = self.inv_fft_norm;

        let _ = self
            .c2r
            .process_with_scratch(&mut self.accum_l, &mut self.time_tmp, &mut self.c2r_scratch);
        for i in 0..CONVOLVER_BLOCK_SIZE {
            self.out_fifo_l[i] = flush_denorm_f32(fin0(self.time_tmp[i] * norm + self.overlap_l[i]));
            self.overlap_l[i] = flush_denorm_f32(fin0(self.time_tmp[CONVOLVER_BLOCK_SIZE + i] * norm));
        }

        let _ = self
            .c2r
            .process_with_scratch(&mut self.accum_r, &mut self.time_tmp, &mut self.c2r_scratch);
        for i in 0..CONVOLVER_BLOCK_SIZE {
            self.out_fifo_r[i] = flush_denorm_f32(fin0(self.time_tmp[i] * norm + self.overlap_r[i]));
            self.overlap_r[i] = flush_denorm_f32(fin0(self.time_tmp[CONVOLVER_BLOCK_SIZE + i] * norm));
        }

        self.fdl_cursor = if self.fdl_cursor == 0 {
            MAX_CONVOLVER_PARTITIONS - 1
        } else {
            self.fdl_cursor - 1
        };
    }
}

/// Sony ES Digital Soundfield reverb kernel combining:
/// - Wet-send-only 115 Hz Butterworth HPF + air-absorption LP
/// - 18-tap Moorer 3D early-reflection tapped delay network
/// - Uniform partitioned True-Stereo FFT convolution (`H_LL, H_LR, H_RL, H_RR`)
/// - Double-buffered pre-allocated IR banks for lock-free venue/IR hot-swaps
pub struct AcousticReverbKernel {
    sr: u32,
    r2c: Arc<dyn RealToComplex<f32>>,
    pub early: EarlyReflectionNetwork,
    convolver: UniformPartitionedConvolver,
    ir_banks: [PartitionedIrBank; 2],
    active_bank: usize,
    // Wet-send-only 1-pole sub-cut HPF & air-absorption LP
    hp_prev_x_l: f64,
    hp_prev_y_l: f64,
    hp_prev_x_r: f64,
    hp_prev_y_r: f64,
    hp_coeff: f64,
    lp_y_l: f64,
    lp_y_r: f64,
    lp_coeff: f64,
    current_params: SoundfieldParams,
}

impl AcousticReverbKernel {
    pub fn new(sample_rate: u32) -> Self {
        let sr = sample_rate.max(8_000);
        let (convolver, r2c) = UniformPartitionedConvolver::new();
        let hp_coeff = (-2.0 * std::f64::consts::PI * 95.0 / sr as f64).exp();
        let lp_coeff = (-2.0 * std::f64::consts::PI * 7_800.0 / sr as f64).exp();

        Self {
            sr,
            r2c,
            early: EarlyReflectionNetwork::new(sr),
            convolver,
            ir_banks: [
                PartitionedIrBank::empty_preallocated(),
                PartitionedIrBank::empty_preallocated(),
            ],
            active_bank: 0,
            hp_prev_x_l: 0.0,
            hp_prev_y_l: 0.0,
            hp_prev_x_r: 0.0,
            hp_prev_y_r: 0.0,
            hp_coeff,
            lp_y_l: 0.0,
            lp_y_r: 0.0,
            lp_coeff,
            current_params: SoundfieldParams::default(),
        }
    }

    pub fn sample_rate(&self) -> u32 {
        self.sr
    }

    pub fn current_params(&self) -> SoundfieldParams {
        self.current_params
    }

    pub fn clear(&mut self) {
        self.early.clear();
        self.convolver.clear();
        self.hp_prev_x_l = 0.0;
        self.hp_prev_y_l = 0.0;
        self.hp_prev_x_r = 0.0;
        self.hp_prev_y_r = 0.0;
        self.lp_y_l = 0.0;
        self.lp_y_r = 0.0;
    }

    pub fn disable_to_bypass(&mut self) {
        self.current_params = SoundfieldParams::default();
        self.early.update_params(0.0, 0.0, 0.0, 0.0);
        self.ir_banks[self.active_bank].clear();
        self.clear();
    }

    /// Synthesizes a diffuse True-Stereo 4-channel Sony ES Soundfield IR via an 8x8
    /// Sylvester-Hadamard FDN + 4-stage Schroeder allpass diffuser + 3-band RT60 damping.
    pub fn configure_venue(&mut self, mut params: SoundfieldParams) {
        params.sanitize();
        self.current_params = params;
        if params.venue == SoundfieldVenue::Bypass || params.rt60_sec <= 0.001 {
            self.disable_to_bypass();
            return;
        }

        let cross_feed = match params.venue {
            SoundfieldVenue::Hall1 => 0.30,
            SoundfieldVenue::OperaHouse => 0.28,
            SoundfieldVenue::JazzClub => 0.27,
            SoundfieldVenue::Church => 0.34,
            SoundfieldVenue::Stadium => 0.32,
            SoundfieldVenue::Studio => 0.26,
            _ => 0.28,
        };
        let lp_hz = match params.venue {
            SoundfieldVenue::Church => 6_600.0,
            SoundfieldVenue::Stadium => 6_500.0,
            SoundfieldVenue::Hall1 => 7_800.0,
            SoundfieldVenue::OperaHouse => 8_400.0,
            SoundfieldVenue::JazzClub => 8_800.0,
            SoundfieldVenue::Studio => 9_800.0,
            _ => 7_800.0,
        };
        self.lp_coeff = (-2.0 * std::f64::consts::PI * lp_hz / self.sr as f64).exp();
        self.early
            .update_params(params.room_size, params.wall_absorbency, params.er_level, cross_feed);

        let ir = synthesize_sony_es_true_stereo_ir(params, self.sr);
        let next = 1 - self.active_bank;
        self.ir_banks[next].load_ir(&ir, &self.r2c);
        self.active_bank = next;
    }

    /// Loads a user-supplied 1/2/4-channel True-Stereo WAV IR directly into the convolver.
    pub fn load_custom_ir(&mut self, ir: &TrueStereoIr) {
        let mut params = SoundfieldVenue::CustomIr.default_params();
        params.er_level = 0.0;
        self.current_params = params;
        self.early.update_params(1.0, 0.2, 0.0, 0.0);
        let next = 1 - self.active_bank;
        self.ir_banks[next].load_ir(ir, &self.r2c);
        self.active_bank = next;
    }

    /// Processes a single stereo wet-send sample (zero heap allocations).
    #[inline]
    pub fn process_wet_sample(&mut self, dry_l: f64, dry_r: f64) -> (f64, f64) {
        let xl = fin0_f64(dry_l);
        let xr = fin0_f64(dry_r);

        // Wet-send-only 1-pole HPF (keeps sub-bass clean inside reverb tank)
        let hp_l = flush_denorm_f64(self.hp_coeff * (self.hp_prev_y_l + xl - self.hp_prev_x_l));
        let hp_r = flush_denorm_f64(self.hp_coeff * (self.hp_prev_y_r + xr - self.hp_prev_x_r));
        self.hp_prev_x_l = xl;
        self.hp_prev_y_l = hp_l;
        self.hp_prev_x_r = xr;
        self.hp_prev_y_r = hp_r;

        // Air-absorption LP
        let lp_b = 1.0 - self.lp_coeff;
        self.lp_y_l = flush_denorm_f64(lp_b * hp_l + self.lp_coeff * self.lp_y_l);
        self.lp_y_r = flush_denorm_f64(lp_b * hp_r + self.lp_coeff * self.lp_y_r);

        let (er_l, er_r) = self.early.process_sample(self.lp_y_l, self.lp_y_r);
        let bank = &self.ir_banks[self.active_bank];
        let (late_l, late_r) = self.convolver.process_sample(self.lp_y_l as f32, self.lp_y_r as f32, bank);

        (fin0_f64(er_l + late_l as f64), fin0_f64(er_r + late_r as f64))
    }

    pub fn active_ir_partitions(&self) -> usize {
        self.ir_banks[self.active_bank].num_partitions
    }
}

/// Generates a Parseval-normalized 4-channel True-Stereo late impulse response modeled
/// with a 4-stage Schroeder allpass diffuser + 8x8 orthogonal Sylvester-Hadamard FDN tank.
pub fn synthesize_sony_es_true_stereo_ir(params: SoundfieldParams, sample_rate: u32) -> TrueStereoIr {
    let sr = sample_rate.max(8_000) as f64;
    let rt60 = (params.rt60_sec as f64).clamp(0.15, 3.8);
    let dur_sec = (rt60 * 1.05).min(3.8);
    let len = ((dur_sec * sr).round() as usize).clamp(CONVOLVER_BLOCK_SIZE, (3.8 * sr) as usize);

    let size = (params.room_size as f64).clamp(0.25, 1.5);
    let wall = (params.wall_absorbency as f64).clamp(0.05, 0.95);
    let hf_rt60 = (rt60 * (0.68 - 0.35 * wall)).max(0.08);

    // Pre-delay scaled by venue size
    let pre_delay_ms = match params.venue {
        SoundfieldVenue::Church => 36.0,
        SoundfieldVenue::Stadium => 42.0,
        SoundfieldVenue::Hall1 => 24.0,
        SoundfieldVenue::OperaHouse => 18.0,
        SoundfieldVenue::JazzClub => 11.0,
        SoundfieldVenue::Studio => 8.0,
        _ => 16.0,
    };
    let pre_delay = ((pre_delay_ms * 0.001 * sr).round() as usize).min(len / 4);

    // 8 mutually prime FDN delay line lengths scaled by room size
    let base_primes_ms = [29.7, 37.1, 41.3, 47.9, 53.3, 59.9, 67.1, 73.7];
    let mut delays = [0usize; 8];
    let mut damp_g = [0.0_f64; 8];
    let mut hf_a = [0.0_f64; 8];
    let mut lp_state = [0.0_f64; 8];
    let mut lines: Vec<Vec<f64>> = Vec::with_capacity(8);
    let mut idx = [0usize; 8];

    for i in 0..8 {
        let d = ((base_primes_ms[i] * (0.55 + 0.55 * size) * 0.001 * sr).round() as usize).max(32);
        delays[i] = d;
        lines.push(vec![0.0_f64; d]);
        // Exact Jot closed-form RT60 gain per delay line: 10^(-3 * d / (rt60 * sr))
        let g_dc = 10.0_f64.powf(-3.0 * (d as f64) / (rt60 * sr));
        let g_hf = 10.0_f64.powf(-3.0 * (d as f64) / (hf_rt60 * sr));
        let ratio = (g_hf / g_dc.max(1.0e-9)).clamp(0.05, 0.995);
        damp_g[i] = g_dc;
        hf_a[i] = ((1.0 - ratio) / (1.0 + ratio)).clamp(0.02, 0.85);
    }

    // 4-stage cascaded allpass diffuser lengths
    let ap_ms = [4.7, 7.3, 11.1, 16.7];
    let ap_g = [0.70, 0.70, 0.625, 0.625];
    let mut ap_bufs: [Vec<f64>; 4] = std::array::from_fn(|k| {
        vec![0.0; ((ap_ms[k] * 0.001 * sr).round() as usize).max(16)]
    });
    let mut ap_idx = [0usize; 4];

    let mut run_fdn = |drive_l: bool| -> (Vec<f32>, Vec<f32>) {
        for l in &mut lines {
            l.fill(0.0);
        }
        lp_state.fill(0.0);
        idx.fill(0);
        for b in &mut ap_bufs {
            b.fill(0.0);
        }
        ap_idx.fill(0);

        let mut out_l = vec![0.0_f32; len];
        let mut out_r = vec![0.0_f32; len];
        let mut v = [0.0_f64; 8];
        let mut m = [0.0_f64; 8];

        for n in 0..len {
            let mut x = if n == pre_delay { 1.0 } else { 0.0 };
            for s in 0..4 {
                let d_len = ap_bufs[s].len();
                let pos = ap_idx[s];
                let d_out = ap_bufs[s][pos];
                let y = -ap_g[s] * x + d_out;
                ap_bufs[s][pos] = x + ap_g[s] * y;
                ap_idx[s] = (pos + 1) % d_len;
                x = y;
            }

            for i in 0..8 {
                let raw = lines[i][idx[i]];
                // 1-pole HF damping filter inside FDN feedback loop
                let lp = (1.0 - hf_a[i]) * raw + hf_a[i] * lp_state[i];
                lp_state[i] = flush_denorm_f64(lp);
                v[i] = lp * damp_g[i];
            }

            // 8x8 orthonormal Sylvester-Hadamard mixing matrix (fast Walsh-Hadamard butterfly)
            let norm = 0.35355339059327373; // 1 / sqrt(8)
            for i in 0..4 {
                let a = v[2 * i];
                let b = v[2 * i + 1];
                m[2 * i] = a + b;
                m[2 * i + 1] = a - b;
            }
            for i in 0..2 {
                let b0 = i * 4;
                let a0 = m[b0];
                let a1 = m[b0 + 1];
                let a2 = m[b0 + 2];
                let a3 = m[b0 + 3];
                v[b0] = a0 + a2;
                v[b0 + 1] = a1 + a3;
                v[b0 + 2] = a0 - a2;
                v[b0 + 3] = a1 - a3;
            }
            for i in 0..4 {
                let a = v[i];
                let b = v[i + 4];
                m[i] = (a + b) * norm;
                m[i + 4] = (a - b) * norm;
            }

            // Inject diffused excitation with asymmetric polarity for L vs R source
            let sgn = if drive_l { 1.0 } else { -1.0 };
            let inj = [
                x * 0.5,
                x * 0.5 * sgn,
                -x * 0.45 * sgn,
                x * 0.45,
                x * 0.4,
                -x * 0.4 * sgn,
                x * 0.35 * sgn,
                -x * 0.35,
            ];
            for i in 0..8 {
                lines[i][idx[i]] = flush_denorm_f64(m[i] + inj[i]);
                idx[i] = (idx[i] + 1) % delays[i];
            }

            // Decorrelated stereo tap extraction
            let yl = (v[0] - v[2] + v[4] - v[6]) * 0.45;
            let yr = (v[1] - v[3] - v[5] + v[7]) * 0.45;
            out_l[n] = flush_denorm_f32(yl as f32);
            out_r[n] = flush_denorm_f32(yr as f32);
        }
        (out_l, out_r)
    };

    let (ll, lr) = run_fdn(true);
    let (rl, rr) = run_fdn(false);

    let mut ir = TrueStereoIr {
        sample_rate,
        ll,
        lr,
        rl,
        rr,
    };
    ir.normalize_and_clamp();
    ir
}

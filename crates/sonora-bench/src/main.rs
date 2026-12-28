use clap::Parser;

#[derive(Parser, Debug)]
#[command(name = "sonora-bench", about = "Sonora Native Stage F2/F4 Verification & DSP Benchmark Gate")]
struct Cli {
    /// Run the complete Stage F2 verification suite including the pathological audio fuzzer.
    #[arg(long)]
    fuzz_audio: bool,

    /// Number of stereo frames per pathological regime.
    #[arg(long, default_value_t = 100_000)]
    frames: usize,

    /// Also run a 10-second stereo realtime-factor throughput benchmark.
    #[arg(long)]
    bench_throughput: bool,

    /// Run the complete Stage F3 verification gate (assets, PBR, VFD, IEEE-754 HDR sanitize, 1080p + 5K renders).
    #[arg(long)]
    verify_f3: bool,
}

fn main() {
    let cli = Cli::parse();
    let mut ran_any = false;

    if cli.fuzz_audio || cli.bench_throughput {
        ran_any = true;
        if let Err(err) = sonora_bench::run_all_stage_f2_gates(cli.frames, cli.bench_throughput) {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.verify_f3 {
        ran_any = true;
        if let Err(err) = sonora_bench::run_stage_f3_verification_gate() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if !ran_any {
        println!("Run with --fuzz-audio and/or --verify-f3 to execute verification gates.");
    }
}

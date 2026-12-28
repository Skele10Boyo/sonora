use std::cell::UnsafeCell;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Arc;

const IDX_MASK: u8 = 0b011;
const DIRTY_BIT: u8 = 0b100;

/// Heap-backed lock-free SPSC triple buffer state.
/// Boxing each slot once at construction avoids placing large structs
/// (such as `AudioFrameSnapshot`) on small thread stacks.
struct TripleBufferShared<T> {
    slots: [UnsafeCell<Box<T>>; 3],
    state: AtomicU8,
}

// SAFETY: At any instant the writer owns a unique slot index, the reader owns a
// distinct slot index, and `state` owns the third middle slot index. Ownership
// transitions strictly via atomic swaps with `Acquire`/`Release` ordering.
unsafe impl<T: Send> Send for TripleBufferShared<T> {}
unsafe impl<T: Send> Sync for TripleBufferShared<T> {}

/// Wait-free single-producer writer handle.
pub struct TripleBufferWriter<T> {
    shared: Arc<TripleBufferShared<T>>,
    write_idx: u8,
}

/// Wait-free single-consumer reader handle for 120+ FPS render threads.
pub struct TripleBufferReader<T> {
    shared: Arc<TripleBufferShared<T>>,
    read_idx: u8,
}

/// Constructs a wait-free, zero-allocation SPSC triple buffer initialized with `initial`.
pub fn triple_buffer<T: Clone + Send>(initial: T) -> (TripleBufferWriter<T>, TripleBufferReader<T>) {
    let shared = Arc::new(TripleBufferShared {
        slots: [
            UnsafeCell::new(Box::new(initial.clone())),
            UnsafeCell::new(Box::new(initial.clone())),
            UnsafeCell::new(Box::new(initial)),
        ],
        // Writer starts on slot 0, middle slot is 1 (clean), reader starts on slot 2.
        state: AtomicU8::new(1),
    });

    (
        TripleBufferWriter {
            shared: Arc::clone(&shared),
            write_idx: 0,
        },
        TripleBufferReader {
            shared,
            read_idx: 2,
        },
    )
}

impl<T> TripleBufferWriter<T> {
    /// Returns mutable access to the producer's exclusively owned slot.
    #[inline]
    pub fn write_slot(&mut self) -> &mut T {
        let idx = (self.write_idx & IDX_MASK) as usize;
        // SAFETY: `self.write_idx` is exclusively owned by this writer until `publish`.
        unsafe { &mut **self.shared.slots[idx].get() }
    }

    /// Atomically publishes the current write slot as the newest snapshot and acquires
    /// the previous middle slot for the next write. Wait-free (`O(1)`, no locks).
    #[inline]
    pub fn publish(&mut self) {
        let next_mid = (self.write_idx & IDX_MASK) | DIRTY_BIT;
        let prev = self.shared.state.swap(next_mid, Ordering::AcqRel);
        self.write_idx = prev & IDX_MASK;
    }
}

impl<T> TripleBufferReader<T> {
    /// Returns the newest published snapshot without blocking or taking a mutex.
    /// Wait-free (`O(1)`): at most one atomic swap when a new frame is available.
    #[inline]
    pub fn read(&mut self) -> &T {
        if self.shared.state.load(Ordering::Acquire) & DIRTY_BIT != 0 {
            let prev = self
                .shared
                .state
                .swap(self.read_idx & IDX_MASK, Ordering::AcqRel);
            self.read_idx = prev & IDX_MASK;
        }
        let idx = (self.read_idx & IDX_MASK) as usize;
        // SAFETY: `self.read_idx` is exclusively owned by this reader until swapped back.
        unsafe { &**self.shared.slots[idx].get() }
    }

    /// Returns `true` if the producer has published a newer snapshot not yet swapped in.
    #[inline]
    pub fn has_new(&self) -> bool {
        self.shared.state.load(Ordering::Acquire) & DIRTY_BIT != 0
    }
}

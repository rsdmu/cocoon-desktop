# Computers

What Cocoon needs, and how fast it answers. **Measured** was run and written down; **target** is what we aim at and have not proved. Nothing else is claimed.

## What each size asks

| Size | Memory (target) | Smallest computer it ran on (measured) | Download | Disk |
|---|---|---|---|---|
| Cocoon Silk | 16 GB; a Mac has an Apple chip | 15.6 GiB, Linux | 9.8 GB | 10.5 GB |
| Cocoon Wing | 24 GB, on a Mac with a Pro, Max or Ultra chip | None yet: a rented server only | 12.6 GB | 13.3 GB |

Download is the size of the model file. Disk is an estimate that adds the application. Cocoon chooses the size: Cocoon Wing only on such a Mac, Cocoon Silk on everything else. Without a graphics part that Cocoon can use, it works and says that it will be slow.

**A graphics card in a PC** (Windows or Linux, x64): Cocoon uses it when it has 6 GB or more of its own, from NVIDIA, AMD (Radeon RX or Pro) or Intel (Arc A or B). The engine puts on the card what it holds and leaves the rest to the processor. When the card fails, the processor does the work. A graphics part that shares the memory of the computer is left alone. Not measured yet with a card in a PC.

On a Mac, Apple chip only: nobody makes the engine for Intel any more. There, and under 16 GB, it says so and offers no download. When the disk is too full, it says what the download takes and what is left, and does not start.

## How fast it answers (measured)

One short letter, the model alone, nothing else asked of the computer.

| Size | Computer | First word | Tokens a second | Memory, one short letter |
|---|---|---|---|---|
| Cocoon Silk | Mac M2 Max, 32 GB | 1.7 s | 22 | 10.1 GiB |
| Cocoon Silk | Linux, 4 processors, 16 GB, rented server | 74 s | 1.8 | 11.5 GiB |
| Cocoon Silk | Linux, 4 older processors, rented server | 28 s | 3.4 to 4.1 | 12.0 GiB |
| Cocoon Wing | The same server | Not noted | 1.0 | 12.2 GiB |
| Cocoon Silk | Linux with an NVIDIA L4 card, with another build of the engine (CUDA) than the one Cocoon comes with | Not noted | 56 | Not noted |
| Cocoon Wing | The same card | Not noted | 20 | Not noted |

A word is a little more than one token. On the slowest line, a letter of 150 words would take about three to four minutes (computed from the figures above, not timed).

That memory was read at one moment. It says too little when the computer is short of memory, and long use takes more.

**Long use.** Cocoon keeps at most 1 GiB of the requests it has already read on 16 GB, 3 GiB on 32 GB. Without this limit, 48 questions on 48 documents took several gigabytes more; with it, they did not. That was run with a smaller model that Cocoon no longer offers.

Sources: [MODEL_EVALUATION.md](MODEL_EVALUATION.md), [VM_TEST_REPORT.md](VM_TEST_REPORT.md); for long use, pull request #66.

## Never measured

- Cocoon Wing on a Mac, or on any computer of a person.
- Long use with either size.
- Any laptop with 16 GB. A recent one should be faster than the rented servers; nobody has timed it.
- Windows with either size. Windows or Linux on ARM.
- A Mac with less than 32 GB.
- A graphics card of AMD or Intel, or one of NVIDIA in a PC.
- The whole of today's Cocoon, with its window open, on any computer but the Mac above.

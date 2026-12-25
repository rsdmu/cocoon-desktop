# Computers

What Cocoon needs, and how fast it answers. **Measured** was run and written down; **target** is what we aim at and have not proved. Nothing else is claimed.

## What each size asks

| Size | Memory (target) | Smallest computer it ran on (measured) | Download | Disk |
|---|---|---|---|---|
| Small | 8 GB | 7.75 GiB, Linux | 2.8 GB | 3.5 GB |
| Medium | 16 GB | 15.6 GiB, Linux | 9.8 GB | 10.5 GB |
| Large | 24 GB | 31.3 GiB, Linux | 37.3 GB: 15.5 for the model, 21.8 read from the disk | 38 GB, on an SSD |

Download is the size of the model files. Disk is an estimate that adds the application. No graphics card is needed; with one of Apple, answers come much faster.

Under 8 GB Cocoon does not start the model: it says so and offers no download. When the disk is too full, it says what the download takes and what is left, and does not start.

## How fast it answers (measured)

One short letter, version 0.2.0, the model alone, nothing else asked of the computer.

| Size | Computer | First word | Tokens a second | Memory, one short letter |
|---|---|---|---|---|
| Small | Mac M2 Max, 32 GB | 0.8 s | 52 | 3.6 GiB |
| Small | The same, without its graphics part | 4.1 s | 18 | 5.5 GiB |
| Small | Linux, 2 processors, 8 GB, rented server | 63 s | 1.4 | 4.8 GiB |
| Small | Windows, 4 processors, 16 GB, rented server | 47 s | 1.4 | 4.4 GiB |
| Medium | Mac M2 Max, 32 GB | 1.7 s | 22 | 10.1 GiB |
| Medium | Linux, 4 processors, 16 GB, rented server | 74 s | 1.8 | 11.5 GiB |
| Large | Mac M2 Max, 32 GB | 0.8 s | 51 | 10.8 GiB |
| Large | Linux, 8 processors, 32 GB, rented server | 21 s | 5.1 | 25.7 GiB |

A word is a little more than one token. On the slowest line, a letter of 150 words would take about three to four minutes (computed from the figures above, not timed).

That memory was read at one moment. It says too little when the computer is short of memory, and long use takes more.

**Long use (measured).** After 48 questions on 48 documents, Small on the Mac M2 Max takes 1.8 GiB, and its model file 2.6 GiB, which the system can take back when it needs room: about 4.4 GiB in all. This was run on 32 GB, with the limit Cocoon sets on a computer with 8 GB: at most 256 MiB for the requests it has already read. The limit grows with the memory: 1 GiB with 16 GB, 3 GiB with 32 GB. Before it, the same questions took 9.5 GiB without the file.

Sources: [MODEL_EVALUATION.md](MODEL_EVALUATION.md), [VM_TEST_REPORT.md](VM_TEST_REPORT.md); for long use, pull request #66.

## Never measured

- Long use on a computer that really has 8 GB, on Windows or on Linux, and with Medium or Large.
- Any laptop with 8 or 16 GB. A recent one should be faster than the rented servers; nobody has timed it.
- Windows with Medium or Large. Windows or Linux on ARM.
- A Mac with Intel, or with less than 32 GB.
- A graphics card of NVIDIA or AMD.
- The whole of today's Cocoon, with its window open, on any computer but the Mac above.

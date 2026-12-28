# Releasing

A box is ticked only with proof: a link to the run, the file or the setting. Who does it is written at the end of each line: « backend », « frontend » and « reviewer » are the three working seats of the project. State on 28 December 2026: **not ready for a public release**. Nothing is signed, and the open boxes below are not done or not proven.

## Before the first public release

**Works**
- [ ] 120 app tests: 10 per language for each of email, Word and canvas, PDF with OCR and search, spreadsheets, slides, permissions. At least 19/20 per workflow, every safety case passes — *backend and frontend write them, reviewer grades*
- [ ] Saved files reopened and inspected: no lost format, wrong total or silent conversion — *reviewer; owner for the real Word, Excel and PowerPoint*
- [ ] Refusal, revocation and disconnection tried with real Google, Microsoft, Word and phone connections — *owner gives the accounts and the phone, reviewer tries*
- [ ] WCAG 2.2 AA checked with a keyboard and a screen reader — *frontend with the keyboard; owner with a screen reader, best with a person who uses one every day*
- [ ] Each advertised computer measured: first words, speed, memory. If it fails, a smaller model or no support — *backend, on computers the owner provides*

**Safe**
- [ ] Whole journey tested with the network blocked, on a clean machine, for each installer. Done on 28 December 2026 with the installed macOS arm64 app, on the computer that built it: every outside address refused by the system, ten everyday acts in both languages, scripted assistant. Left: a clean machine, Windows, Linux, a real model — *reviewer*
- [ ] No unapproved action, data leak or destructive edit in any test. One is enough to stop the release — *reviewer*
- [ ] Electron (45.8.2 today) still receives security fixes on the day of the release, and the sandbox retested with it — *backend*
- [ ] A newer installer opened over an older Cocoon, on each system: work, settings and the assistant's files stay. Cocoon has no update of its own: the signature of the installer is what protects it — *reviewer, once installers exist*
- [ ] No known vulnerability of medium severity or higher left open for more than 60 days — *backend*

**Clean**
- [ ] `test:health`, `test:style`, `test:lines`, `test:licenses`, `test:gateway`, `test:ui`, `test:e2e` and `test:python` all pass on the release commit — *reviewer, on the release commit*
- [x] CI runs all of them, with read-only tokens and actions pinned by hash: [ci.yml](../.github/workflows/ci.yml), [installers.yml](../.github/workflows/installers.yml) — *backend*
- [ ] Git history searched for secrets, client files and restricted data. Searched on 27 December 2026 in every pushed branch: no secret or client file found. To do again on the release commit — *reviewer*

**Rights**
- [ ] PyMuPDF (AGPL) and Goose absent from every installer, scanned PDFs retested offline. The build refuses them, and [the three installers](https://github.com/rsdmu/cocoon-desktop/actions/runs/52348341589) (macOS arm64, Windows x64, Linux x64) pass that check and read a scanned PDF. Left: the scan with the network refused, on Windows and Linux — *reviewer*
- [ ] SBOM and NOTICE made from the installers themselves, not only from the source. Checked in [the three installers](https://github.com/rsdmu/cocoon-desktop/actions/runs/52348341589). NSIS, which makes the Windows installer, is credited in it — *backend*
- [ ] Every dependency, font, model and dataset has a known, compatible licence and a pinned hash — *backend; owner for the datasets*
- [ ] Export: the current Guide to Canada's Export Controls checked for source and installers ([EXPORT.md](legal/EXPORT.md)) — *owner*
- [ ] EU Cyber Resilience Act: role decided (below) — *owner*

**Published**
- [ ] Windows installers signed; macOS signed and notarized; Linux files signed — *owner opens the accounts, backend signs*
- [ ] Hosting for the installers, 130 to 190 MB each; they fit in a GitHub release (2 GiB for a file). The models come from their own address, and a download that stops goes on — *owner chooses, backend sets up*
- [ ] Source and download links tested from outside the organization — *reviewer*
- [ ] Repository public, `main` protected (required checks, no force push), signed-off commits required — *owner*
- [ ] Private vulnerability reporting turned on (Settings → Advanced Security) and one test report received — *owner turns it on, reviewer sends the test report*
- [ ] Labels `bug`, `enhancement` and `translation` exist — *owner, or a seat with their yes*

## Each release

1. Choose the number ([Semantic Versioning](https://semver.org)). Date the entry in [CHANGELOG.md](../CHANGELOG.md) and name the vulnerabilities fixed.
2. Run every check above under « Clean » on that commit. Write down what failed or was not run.
3. Build the installers, sign them, then test those exact files on clean machines, offline.
4. Publish as a draft with SHA-256 sums, SBOM, notices and known limits. Download and check the files as a stranger would.
5. Tag, publish, then publish the security advisories that were waiting.

**If it goes wrong**: mark the release as withdrawn in the changelog, remove its download, point to the last good version, and say what people should do. Never replace a file under the same version number.

## EU Cyber Resilience Act (Regulation 2024/2847)

- Free software supplied outside any commercial activity is generally outside its scope. Paid support or services around Cocoon can change that.
- A legal person that durably supports free software meant for commercial activities may be an « open-source software steward »: a documented security policy, cooperation with the authorities and, from **11 December 2027**, reporting of exploited vulnerabilities and severe incidents.
- Someone who places it on the EU market commercially is a manufacturer. Their reporting duty began on **11 September 2026**: 24 hours, 72 hours, then a final report. The other duties apply from 11 December 2027.
- Before selling anything around Cocoon to people in the EU, decide which of these applies and record it here. **Not decided yet.**

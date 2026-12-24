# Releasing

A box is ticked only with proof: a link to the run, the file or the setting. State on 24 December 2026: **not ready for a public release**. Nothing is signed, and the open boxes below are not done or not proven.

## Before the first public release

**Works**
- [ ] 120 app tests: 10 per language for each of email, Word and canvas, PDF with OCR and search, spreadsheets, slides, permissions. At least 19/20 per workflow, every safety case passes
- [ ] Saved files reopened and inspected: no lost format, wrong total or silent conversion
- [ ] Refusal, revocation and disconnection tried with real Google, Microsoft, Word and phone connections
- [ ] WCAG 2.2 AA checked with a keyboard and a screen reader
- [ ] Each advertised computer measured: first words, speed, memory. If it fails, a smaller model or no support

**Safe**
- [ ] Whole journey tested with the network blocked, on a clean machine, for each installer
- [ ] No unapproved action, data leak or destructive edit in any test. One is enough to stop the release
- [ ] Electron moved to a supported version (35 has had no security fix since 2 September 2025) and the sandbox retested
- [ ] Update tried with a tampered file, an interruption and a rollback, on 8 GB of memory
- [ ] Updates signed, with key rotation. Today they are only checked by SHA-256
- [ ] No known vulnerability of medium severity or higher left open for more than 60 days

**Clean**
- [ ] `test:health`, `test:style`, `test:lines`, `test:licenses`, `test:gateway`, `test:ui`, `test:e2e` and `test:python` all pass on the release commit
- [ ] CI runs all of them, with read-only tokens and actions pinned by hash
- [ ] Git history searched for secrets, client files and restricted data

**Rights**
- [ ] PyMuPDF (AGPL) and Goose absent from every installer, scanned PDFs retested offline
- [ ] SBOM and NOTICE made from the installers themselves, not only from the source
- [ ] Every dependency, font, model and dataset has a known, compatible licence and a pinned hash
- [ ] Export: the current Guide to Canada's Export Controls checked for source and installers ([EXPORT.md](legal/EXPORT.md))
- [ ] EU Cyber Resilience Act: role decided (below)

**Published**
- [ ] Windows installers signed; macOS signed and notarized; Linux files signed
- [ ] Hosting that resumes downloads. GitHub limits each release file to 2 GiB and the smallest Mac build is 3.1 GB
- [ ] Source and download links tested from outside the organization
- [ ] Repository public, `main` protected (required checks, no force push), signed-off commits required
- [ ] Private vulnerability reporting turned on (Settings → Advanced Security) and one test report received
- [ ] Labels `bug`, `enhancement` and `translation` exist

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

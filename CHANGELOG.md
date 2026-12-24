# Changelog

What people will notice, newest first. Format: [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/). Numbers follow [Semantic Versioning](https://semver.org).

## [Unreleased]

### Added
- A new interface in English and French: your work on the left, the conversation on the right. Text, sheets, slides and emails open on the canvas
- Proposed changes that you accept or refuse one by one
- A local gateway, so that the desktop window, a browser on the same computer, Word and a phone share one workspace
- Optional connections to Google and Microsoft, and a browser reader. Nothing is sent without an approval that shows it
- Plugins, with six included: everyday writing, email replies, meetings, translation, municipal work in Québec, and a calculator
- A pane in Microsoft Word
- Phone pairing on the local network with a one-time code, approved on the computer
- A harness around the local model that prepares the sources and checks figures, names and form in its answers
- Policies for security, contributions, conduct, help and releases

### Changed
- The code is split into packages with checked boundaries: `shared`, `kit`, `gateway`, `harness`, `desktop`

### Removed
- Goose, replaced by Cocoon's own harness
- PyMuPDF (AGPL), replaced for reading scanned PDF pages

### Security
- Conversations, settings and account tokens are encrypted on disk (AES-256-GCM)

## 0.2.0 - 2026-12-14

First internal version. Its installers are unsigned and were not published.

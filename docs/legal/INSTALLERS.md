# Installers, stores and connections: what each owner requires

Written on December 24, 2026, from the sources in [SOURCES.md](SOURCES.md). No published installer of Cocoon is signed yet.

## Decision

1. Distribute signed files from our own site and release page. No store for now.
2. Mac: Apple Developer ID and notarisation. Windows: Microsoft Artifact Signing, the new name of Azure Trusted Signing.
3. Connections: each organization registers its own application. Cocoon ships no shared Google or Microsoft ID.
4. Word: set up on each computer for a trial; an administrator deploys the pane for an organization.

## Mac

- Needed: the Apple Developer Program (99 USD a year), a legal entity (no trade name), its D-U-N-S number, a public website and an email on its domain.
- Each file of code is signed with a Developer ID certificate, the hardened runtime and a secure timestamp, sent to Apple for notarisation, then the ticket is stapled so that a computer without a connection can check it.
- `packaging/build_macos.sh` signs when `APPLE_SIGNING_IDENTITY` is set. It does not yet pass `--timestamp`, submit to `notarytool` or staple. A build made today is therefore not notarised, whatever its signature.

## Windows

- Artifact Signing gives public certificates to organizations in Canada. It asks for the legal name, the business number, a website and an email on the same domain, and the ID of one representative. Validation takes 1 to 30 business days or more.
- `packaging/build_windows.ps1` signs the programs when `WINDOWS_SIGN_CERT_THUMBPRINT` is set, with a certificate installed on the computer. Two things remain: call Artifact Signing instead, and sign the setup file itself, which is built after that step.
- A signature names the publisher. It does not promise that Windows will show no warning for a new file.

## Linux

An archive with a published SHA-256. No signing authority is required.

## What stores would add

| Store | What it adds | For Cocoon |
|---|---|---|
| Mac App Store | Sandbox, no added code or programs, updates only by the store, no installer | Does not fit: Cocoon starts its own model server, prepares Word and changes its own certificate |
| Microsoft Store | Signed programs, silent and complete installer, a fixed address for each version | Possible later, after signing |
| Microsoft Marketplace (Word pane) | Review, Office.js from Microsoft's address, works on every platform it declares | Does not fit a pane that needs a program on the same computer |

## The Word pane

- Cocoon places its manifest where Word reads add-ins under development. Microsoft calls this sideloading and keeps it for tests, not for production. It suits a person trying Cocoon on their own computer.
- An organization deploys the manifest from the Microsoft 365 admin center (Integrated apps, or Centralized Deployment). Each computer still needs Cocoon and its local certificate. This route has not been tested.
- `office.js` is loaded from Microsoft's address, as Microsoft asks. Cocoon does not ship it; Microsoft's own licence applies to it.

## Google connection

Cocoon asks for `gmail.readonly` and `drive.readonly`, which Google calls restricted, `calendar.readonly` and, only if the person allows sending, `gmail.send` and `drive.file`.

| Who owns the OAuth client | What Google asks |
|---|---|
| The organization, audience « Internal » | No verification, no warning, only its own accounts. The project must belong to the organization |
| One person, for themselves | No verification |
| Cocoon Lab, one client for everyone | Verification of the brand and of each scope, a public privacy policy, a justification, and a yearly security assessment (CASA) if the data can reach a server. More than 100 people cannot use it before that |

We choose the first two. All of them follow the Google API Services User Data Policy: data only for what the person sees and asks, no advertising, no sale, no training of a general model. The help page of the site carries the required statement. A change that would send Google data to a server of ours, or use it for training, breaks this and must not be merged.

## Microsoft connection

Cocoon asks for `Mail.Read`, `Files.Read`, `Calendars.Read`, `User.Read`, `offline_access` and, only if the person allows sending, `Mail.Send` and `Files.ReadWrite`. It is a public client with a device code and has no secret.

- In an organization on Microsoft's recommended consent settings, people cannot accept `Mail.Read` or `Calendars.Read` themselves: an administrator approves them.
- An organization can also block sign-in by device code. Then the connection does not work until its administrator allows it for this application.
- One shared application for everyone would need publisher verification (a verified Microsoft partner account, a work tenant and a domain). An application registered inside the organization does not.

## How to say it in the interface

- « At work, ask your administrator for these values. » Never « just sign in » where an approval is needed.
- « Works with Word », « connects to Google Workspace ». Never « for Google », « certified », « approved », « partner », nor a logo.

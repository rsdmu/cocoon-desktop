# Data map

What Cocoon stores, what leaves the computer, and where the code does it. Read from the code on December 28, 2026. The notice ([EN](PRIVACY.en.md), [FR](PRIVACY.fr.md)) says nothing that is not here. A change to one of these paths changes this file and the notice.

« Data folder »: `cocoon-state` in the application data folder of the person's account (`packages/desktop/src/main/main.ts`).
« Sealed »: AES-256-GCM, one file a record (`packages/gateway/src/vault.ts`). The key is wrapped by the system: Keychain, DPAPI or Secret Service (`services/hostElectron.ts`, `createSafeKeeper`). Without a system store, and always when Cocoon is started without its window (`serve.ts`), the key is a file that only the person's account can read (`keeper.ts`).

## On the computer

| What | Where | Protected | Kept |
|---|---|---|---|
| Conversations, proposed changes, approvals | `vault/sessions` | Sealed | Until the person deletes them; or 0, 30, 90 or 365 days when they choose it (`sessions/retention.ts`). Asked what was said before, Cocoon reads the other conversations (`engine/past.ts`), never those without memory, nor from a phone, nor with the memory off. The passages it cites stay in the new conversation until that one is deleted |
| Working documents, their versions, pictures, originals | `vault` (`docs`, `docsource`, `originals`…) | Sealed | With their conversation |
| Invoices given in the window, when a sheet is made from them | `vault/docuploads` (`docs/maker.ts`) | Sealed | With their sheet: deleted with its conversation. A phone cannot open them from there, and is given their names only. The sheet says beside each value the file and the line it was read from; a saved Excel file has the name of the file only |
| Settings, letterhead, signature | `vault/app` | Sealed | Until changed |
| What the person asked Cocoon to remember: their own typed words, the day, the title of the conversation, and what it took the place of. Of an offer to remember, only a fingerprint | `vault/app/memory` (`memory/store.ts`) | Sealed | Until the person deletes it in the settings, one line at a time or all at once. Deleting conversations leaves it. A line deleted with « Forget … » stands whole in that conversation, for « Undo », until the conversation is deleted. No password, card, bank or social insurance number that Cocoon recognizes is kept there |
| Account address, sign-in tokens, setup values | `vault/connectors` | Sealed | Tokens and address: until disconnected. Setup values: stay after disconnecting |
| Devices with access | `vault` | Sealed; only a SHA-256 of the token | Phone 12 h at most; browser 12 h and Word 90 days after last use |
| Certificate keys for Word and phones | `vault/tls` | Sealed | Renewed by Cocoon |
| Copies made before a file is replaced | `vault/backups` | Sealed | As long as the same setting says (`files/tidy.ts`), or until the person deletes them there (`DELETE /api/replaced`); deleting conversations leaves them |
| Allowed files and folders, list of saves (paths, dates, fingerprints) | Permission file in the data folder | **Not sealed** | Permission: until removed. List of saves: no limit |
| Files saved by the person | The folder they choose; `Documents/Cocoon` by default | As that folder | The person decides |
| What the person says to Cocoon in place of typing | Memory (`services/voice/dictation.ts`) | Never written to the disk, nor sent. The microphone opens after a press, for our own window only (`main.ts`) | Until the words are written |
| Meetings the person records: the sound, the words, the names given to the voices, notes typed meanwhile | `vault/recording-sound`, `vault/recording-words`, `vault/recordings` (`services/voice/kept.ts`) | Sealed, part by part as it comes. On this computer only: a phone and Word are refused. No voice is recognized from one meeting to the next | With their conversation. The sound can be deleted alone |
| Files given through a browser or dropped in the window | Memory, then a private temporary folder | Account only | 1 hour (`docs/uploads.ts`), except the invoices above |
| Working copies during one act | `files/work` | Account only | Deleted after the act, and at the next start |
| Records that no longer open | `vault/*.damaged` | Sealed | No limit |
| Files of the assistant and of the voice, plugins, window position | Data folder | Not sealed; no work content from Cocoon | Until removed |

Cocoon writes no log file and has no usage statistics and no crash report.

Removing Cocoon, from its settings (`services/removal.ts`) or by the uninstaller of Windows (`assets/installer/uninstall.nsh`), asks what becomes of the content. The files of the assistant and of the voice leave with the app in every case.

| Answer | What happens |
|---|---|
| Keep, chosen when nothing is said | The data folder stays, until the person deletes it |
| 90 days | A note with the date is written in the data folder, and the computer deletes the folder after that date: a daily agent on a Mac (`~/Library/LaunchAgents/org.cocoonlab.cocoon.content.plist`), a scheduled task on Windows (« Cocoon content », `installer/later.ps1`). Opening Cocoon again before takes the note away, and all stays. Not offered on Linux |
| Delete | Everything Cocoon keeps for this account is deleted once it has quit |

It speaks only of the account that removes it: those of other people on the same computer stay, and so do the files saved in the person's own folders. A Mac app put in the Trash by hand, and a Linux package, ask nothing: the data folder stays.

## Leaving the computer

| When | To | What | Asked first |
|---|---|---|---|
| The files of the assistant, or of the voice, are downloaded | huggingface.co and its delivery servers | An ordinary download request, with the IP address. No work content | The person starts it |
| Sign-in | Google or Microsoft | Setup values, permissions asked, sign-in | The person starts it, on the provider's page |
| Search or read through a connection | Google or Microsoft | The search words, the item asked for | The connection is on and the person asks |
| Send an email, add a file | Google or Microsoft | The message or the file | Each time, with an approval that shows it |
| Access is renewed | Google or Microsoft | The renewal token | No; part of the connection |
| A web page is read | The site named, and those it redirects to | The address, the IP address, the name « Cocoon ». No cookie | The person gives the address |
| The Word pane opens | Microsoft (`officeapis.public.onecdn.static.microsoft`) | A request for Microsoft's Office script, with the IP address | Installing the pane |
| A phone is paired | The phone, on the local network, encrypted | One conversation and its documents. What it asks is answered with the memory, and may add to it, unless the memory is turned off for phones in the settings. Never the list of what is remembered | Same four digits, then a yes |
| Spelling is checked, Windows and Linux | A Google delivery server, by default in Electron | A request for a dictionary, with the IP address. Not the text | **No** |
| A plugin runs a program | Whatever that program contacts | Whatever that program sends; Cocoon cannot prevent it | The person allows the plugin |

Nothing goes to Cocoon Lab. Cocoon does not look for a newer version: the settings give the address of the page where the person downloads the installer.

## Gaps to close in the code

1. `packages/desktop/src/main/main.ts:115`: the window leaves Electron's spell checker on, so Windows and Linux may fetch a dictionary from Google without asking.
2. Data stays after removing Cocoon unless the person says otherwise, and always when they put the Mac app in the Trash by hand. The Microsoft APIs terms (5 c) ask for deletion at uninstall.
3. `packages/gateway/src/connectors/account.ts` (`forget`): the client secret stays after disconnecting.
4. No link to the privacy notice in the app. Google asks for one, easy to find.

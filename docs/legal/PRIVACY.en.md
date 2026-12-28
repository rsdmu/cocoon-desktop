# Privacy

Cocoon application and its public site. December 28, 2026. [Français](PRIVACY.fr.md) (both versions have equal value).

## In short

- Your work stays on your computer. Cocoon Lab does not receive your files, conversations or emails.
- No Cocoon account, no usage statistics, no crash reports, no advertising.
- Something goes to another service only when you use it: a connection, a web page, a download, the Word pane, a plugin. One exception: on Windows and Linux, a spelling dictionary may be fetched from Google.
- Cocoon sends a message or adds a file to your account only after you approve it.

## Who is responsible

You decide what Cocoon works on. At work, your organization is responsible for the personal information it handles with Cocoon. Cocoon Lab does not hold it, cannot see it and does not process it for you.

Cocoon Lab, in Montréal, Québec, is responsible only for what you send it yourself, such as an email.

## What stays on your computer

Conversations, working documents, what you asked Cocoon to remember, the copies made before a file is replaced, settings and sign-in tokens are encrypted. The key is kept by your system when it offers a place for it; otherwise, in a file that only your computer account can read.

When you speak in place of typing, your computer turns the sound into words. The sound goes nowhere. It is not written to the disk, except when you record a meeting: it is then encrypted and kept with its conversation until you delete it, and you can delete the sound alone. The microphone opens only when you press its button. Tell the others that you are recording.

Two things are not encrypted by Cocoon: the files you save, and the list of allowed folders and saved files. Protect your computer with a password and disk encryption.

## What leaves, and when

| When | Who receives it | What |
|---|---|---|
| You download the assistant, or the files of the voice | Hugging Face | A download request |
| You connect an account | Google or Microsoft | Your sign-in, then your searches and the items you ask for |
| You approve a message or a file | Google or Microsoft | That message or file |
| You give a web address | That site | A request for the page, without cookies |
| You open the Word pane | Microsoft | A request for its Office script, not your document |
| You pair a phone | Your phone, on your network | One conversation and its documents |
| You write, on Windows or Linux | Google | A request for a spelling dictionary, not your text |
| You allow a plugin | Depends on the plugin | A program in a plugin can send data by itself. Allow only those you trust |

These services see your IP address, as with any visit, and follow their own policies. They may process data outside Québec and Canada.

## Google and Microsoft

Connections are off at first, then read-only. Cocoon reads emails, files and events only to do what you ask. What it reads is handled on your computer; passages may stay in the conversation, encrypted, until it is deleted.

Cocoon's use and transfer of information received from Google APIs follows the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. Data from Google or Microsoft is not sold, is not used for advertising, and is not used to train AI models.

To end access, disconnect in Cocoon. Cocoon asks Google to cancel it. Microsoft gives no such means to this kind of application, so also remove Cocoon at [account.live.com/consent/Manage](https://account.live.com/consent/Manage) (personal account) or [myapps.microsoft.com](https://myapps.microsoft.com) (work account). For Google, you can check at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).

## How long, and how to delete

- Conversations and their working documents: until you delete them, unless you choose 0, 30, 90 or 365 days in Settings. You can delete them all at any time. Invoices that you drop in the window to make a sheet are kept with that sheet, and deleted with it. When you ask what was said in past conversations, passages of them stay in the new one until you delete it. Conversations without memory are never searched. What you asked Cocoon to remember stays until you delete it in Settings, one line at a time or all at once. A line that you delete with “Forget …” also stands in that conversation, so that you can undo it, until you delete the conversation.
- Phone: access ends after 12 hours at most, or when the computer is locked.
- Copies of replaced files: for the time chosen in the same setting, or until you delete them there. Deleting conversations leaves them. The values you entered to set up a connection: until you delete Cocoon's data folder.
- When you remove Cocoon, from its settings or with the uninstaller of Windows, it asks what becomes of what you made: keep it, delete it in 90 days, or delete it now. Unless you choose otherwise, it stays. The 90 days are not offered on Linux, and they end if you open Cocoon again. If you put the Mac app in the Trash yourself, nothing is asked and it stays. To erase everything yourself, delete `cocoon-state` in the application data folder of your account. Files you saved elsewhere stay.

## Automated decisions

Cocoon proposes text and changes; a person accepts or declines them. It is not made to decide about people. An organization that uses it to help with such a decision keeps its own duties to inform and to review.

## Your rights

What Cocoon keeps is in your hands: you can read, correct, export and delete it on your computer. If an organization uses Cocoon with information about you, ask that organization.

For what you sent to Cocoon Lab, you can ask for access, correction or deletion, or withdraw your consent. The person with the highest authority at Cocoon Lab is responsible for the protection of personal information: [rashid@cocoonlab.ai](mailto:rashid@cocoonlab.ai). You can also complain to the [Commission d'accès à l'information](https://www.cai.gouv.qc.ca) in Québec, the [Privacy Commissioner of Canada](https://www.priv.gc.ca), or the authority where you live.

## This site

It sets no cookies and does no tracking. Your browser keeps your language and theme. The host of the site and GitHub, where the installers and the source code are, receive ordinary connection data such as your IP address.

## Changes

A change to this notice is dated here and kept in the public history of the project. A new use of data will be announced before it begins.

# Privacy impact assessment: Cocoon

Sheet for the public body to complete. Product facts are already filled in, from the code on December 24, 2026 ([data map](DATA_MAP.md)). « To complete » needs your judgment: Cocoon Lab cannot conclude for you. [Français](PIA_TEMPLATE.fr.md)

Framework: Québec's Access Act (CQLR, c. A-2.1), s. 63.5. The assessment is proportionate to the sensitivity, purpose, quantity, distribution and medium of the information. Your access to information committee is consulted **from the start of the project**. Check the text in force on LégisQuébec.

## 1. The project

| | |
|---|---|
| Public body, department | To complete |
| Project lead | To complete |
| Person in charge of the protection of personal information | To complete |
| Committee consulted on | To complete |
| Product and version | Cocoon, version: to complete |
| Purpose and need | To complete (e.g. review letters, check a budget) |
| Who will use it | To complete |
| Other solutions considered | To complete |

## 2. The information

| Category | Needed for the purpose? | Sensitive? | People concerned, quantity |
|---|---|---|---|
| To complete (e.g. names and addresses of citizens) | | | |
| To complete (e.g. employee files) | | | |

Not to be used: to complete (e.g. health information, court files).

## 3. The path of the information (product facts)

| Step | What Cocoon does |
|---|---|
| Collection | Reads the files and folders the person chooses. No collection by Cocoon Lab |
| Use | The assistant runs on the computer, without internet |
| Keeping | Conversations and working documents encrypted (AES-256-GCM), 90 days by default; 0, 30, 90 or 365 by choice |
| Not encrypted by Cocoon | Saved files, copies made before replacing (no time limit), list of allowed folders and saves |
| Communication | None to Cocoon Lab. To Google, Microsoft, a site or a plugin only if the person turns it on |
| Destruction | Deletion in Settings. Copies and the `cocoon-state` folder are deleted by hand |
| Portability (s. 63.5, para. 3) | Export to Word, Excel, PowerPoint, email |

## 4. Default settings

Section 63.7 concerns services offered to the public. For internal use, it is good practice.

| Setting | At first |
|---|---|
| Google, Microsoft, web pages | Off, then read-only for accounts |
| Sending a message or a file | Approval asked each time |
| Statistics and crash reports | Do not exist |
| Access to folders | None before permission |
| Phone | None; one conversation, 12 hours at most, no right to approve |

## 5. Communication outside Québec (s. 70.1)

Cocoon alone, without a connection or plugin, does not communicate the content of the work. Technical requests, with the IP address, may go to Hugging Face (assistant download), Microsoft (Word pane script) and Google (spelling dictionary, on Windows and Linux).

If you turn on Google, Microsoft or a plugin that communicates:

| To assess | Answer |
|---|---|
| Sensitivity and purpose | To complete |
| Place of processing under your contract with the provider | To complete |
| Protection measures, including contractual ones | To complete |
| Legal framework of that place | To complete |
| Written agreement | To complete |
| Adequate protection? | To complete |

## 6. Automated decisions (s. 65.2)

Cocoon proposes; a person accepts or declines its changes. It makes no decision. If a decision about a person were based **exclusively** on automated processing, the public body would have to inform that person and allow review by a member of its staff.

Planned use to prepare decisions about people: to complete.

## 7. Risks and measures

| Risk | Product measure | Measure of the public body | Remaining risk |
|---|---|---|---|
| Lost or stolen computer | Conversations encrypted; copies and saved files not encrypted | Disk encryption, password, locking | To complete |
| Kept too long | Adjustable time | Set the time; empty `backups` under your retention schedule (s. 73) | To complete |
| Inaccurate answer | Changes are visible, and the person accepts or declines them | Review, train staff | To complete |
| Sent to the wrong person | Recipient and content shown before sending | Keep read-only unless needed | To complete |
| Hidden instruction in a file | Content treated as data; approval before anything is sent | Open files from known sources | To complete |
| Untrusted plugin | Declares what it does; off at first. Cocoon cannot contain its program | Forbid or approve plugins | To complete |
| Access from a phone | Four digits to compare, 12 hours at most | Allow or not | To complete |

## 8. Confidentiality incident (ss. 63.8 to 63.11)

Cocoon Lab does not hold your information and cannot see an incident on your side. The public body reduces the risk, promptly notifies the Commission and the people concerned if there is a risk of serious injury, and keeps a register. For a flaw in the product: the project's private security advisory on GitHub.

Internal contact: to complete.

## 9. Conclusion

| | |
|---|---|
| Permitted uses | To complete |
| Prohibited uses | To complete |
| Permitted connections and plugins | To complete |
| Chosen retention time | To complete |
| Measures to take, by whom, by when | To complete |
| Decision, name, date | To complete |
| Next review (new version, connection or use) | To complete |

Guide of the Commission d'accès à l'information (French): [Réaliser une évaluation des facteurs relatifs à la vie privée, version 3.1](https://www.cai.gouv.qc.ca/uploads/pdfs/CAI_GU_EFVP.pdf).

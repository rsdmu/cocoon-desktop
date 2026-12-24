# Encryption and export

A description for people who redistribute Cocoon. Not legal advice.

**What Cocoon uses.** Published, standard algorithms from its platform (Node.js and Electron); it defines none of its own.

| Use | Algorithm |
|---|---|
| Conversations, settings and account tokens at rest | AES-256-GCM; the key is wrapped by the system keychain when there is one |
| Word pane and paired phones | TLS, with P-256 certificates made on the computer |
| Google, Microsoft, web pages and model downloads | TLS |
| Checking downloads and updates | SHA-256 |

**United States.** Source code that is publicly available and classified 5D002 is not subject to the EAR. The e-mail notice to BIS and the NSA in 15 CFR 742.15(b)(2) applies to « non-standard cryptography ». Cocoon uses none, so on our reading no notice is due. This changes if someone adds a secret or home-made algorithm: do not.

**Canada.** Encryption is controlled by Category 5, Part 2 of the Export Control List. The General Software Note leaves out software « in the public domain », meaning available without restriction on further dissemination, which is how this source is meant to be published. We relied on extracts of an older edition of the Guide (December 2012). The current edition, and its effect on built installers, must be checked before the first public release ([RELEASING.md](../RELEASING.md)).

**You.** The Apache-2.0 licence gives no exemption from export, import or sanctions law. If you modify, sell or ship Cocoon, check the rules of your country.

# Privacy policy for Offboard Check

Last updated: 28 December 2026

Offboard Check doesn't collect, store, sell or share any data. There are no analytics and no servers of our own.

**What it reads.** When you check a user, it reads your Salesforce session cookie, so it can ask your own org about that user. It reads the user's name, profile, role, logins, connected apps, permissions and group memberships, how many records belong to them, and the org's setup and code where they could be mentioned.

**Where it goes.** Requests go from your browser straight to your own Salesforce org over HTTPS. The session is used only for those requests. Nothing is sent to the developer or to anyone else.

**What it keeps.** Nothing. The result is gone when you close the page, unless you copy or download it yourself.

**What it changes.** Nothing. It only sends read requests.

**Permissions**

- `cookies`: to use the Salesforce session you already have.
- Access to `my.salesforce.com`: to read from your org's API.
- Access to `lightning.force.com` and `my.salesforce-setup.com`: to show the button when you look at a user.

Questions: [open an issue](https://github.com/muhammadahmadsiddiqui/salesforce-offboard-check/issues).

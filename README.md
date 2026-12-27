# Offboard Check for Salesforce

**See what breaks before you deactivate a Salesforce user.**

A free browser extension for Chrome, Edge and Firefox. Pick the person who is leaving and get one list of everything in the org that depends on them, what to do about each thing, and a link to the right Setup page.

![The result for Priya Nair: Salesforce won't allow the deactivation yet, with the email alerts, workflow tasks and assignment rules to change first](docs/result.png)

<sub>The screenshots show example data.</sub>

## Why

When you deactivate a user, Salesforce may refuse and name one reason. You fix it, try again, and get the next one. Worse are the things it doesn't mention: the integration that logs in as them, the nightly job, the dashboard that runs as them, the flow with their Id in it. Those fail later.

Offboard Check looks for all of it at once.

## What you get

| Group | What it covers |
| --- | --- |
| **Salesforce refuses until you change these** | Email alerts, workflow field updates and tasks, lead and case assignment rules, case escalation rules, default case owner, automated case user, custom hierarchy fields on other users |
| **These stop working** | Approval processes, flows, Apex and Visualforce with a hardcoded user, integrations and connected apps, scheduled jobs, dashboards, outbound messages, queues with nobody else in them, sites, inbound email services, event triggers, reporting snapshots, managers and delegated approvers, forecast managers, the last full admin |
| **Work to hand over** | Pending approval requests, open opportunities, cases, leads, tasks and events, and every record they own, custom objects included |
| **Worth a look** | Custom labels and custom metadata that contain the user, shared queues, public groups, lookups to the user, private reports |

You can also:

- **Pick who takes over** and see which permission sets, licenses, queues and groups they are missing.
- **Copy a checklist** for your ticket, download a CSV, or save a PDF.
- **Check again** after you fix something.

![Approvals, flows and integrations that stop working](docs/breaks.png)

![Approval requests, open work and owned records to hand over](docs/handover.png)

## Install

It isn't in the browser stores, so you load it from a folder. It takes about a minute.

1. Download the [ZIP of this repository](https://github.com/muhammadahmadsiddiqui/salesforce-offboard-check/archive/refs/heads/main.zip) and unzip it.
2. **Chrome or Edge:** open `chrome://extensions` or `edge://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the `extension` folder.
   **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and choose `extension/manifest.json`. Firefox removes it when you close the browser.
3. Open a user in Salesforce Setup and click **Offboard check** on the right edge. You can also click the extension's icon from any Salesforce tab.

## Is it safe?

- **It only reads.** It never deactivates anyone and never changes your org. The one file that talks to Salesforce, [`session.js`](extension/session.js), can only send read requests.
- **Your data stays with you.** It goes from Salesforce to your browser and nowhere else. No servers, no analytics.
- **It uses your own access.** It reads the Salesforce session you're already signed in with, so it sees what you can see. Use it as an admin for a complete result.

More in the [privacy policy](PRIVACY.md).

## What it can't see

- The default workflow user, default lead owner and default lead creator can't be read by any tool. The page lists them with links so you can check by hand.
- Integrations are found through 90 days of login history and the connected apps with a saved login. Something that runs once a year may be missing.
- Code and flows inside installed packages are hidden by Salesforce.
- If a check fails, for example because you don't have access, it's listed under **Could not be checked**.

## How it was tested

Each of these was set up in a real org, one at a time, and compared with what Salesforce answers when you deactivate the user: email alerts, field updates, workflow tasks, lead and case assignment rules, escalation rules, default case owner, automated case user and custom hierarchy fields. The whole extension was then run in Chrome and Firefox.

Run the unit tests with Node.js 22 or later. There is nothing to install:

```
npm test
```

Found something it misses? [Open an issue](https://github.com/muhammadahmadsiddiqui/salesforce-offboard-check/issues).

## License

[MIT](LICENSE)

Not affiliated with Salesforce.

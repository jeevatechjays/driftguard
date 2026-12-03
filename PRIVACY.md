# DriftGuard — Privacy Policy

_Last updated: 3 December 2026_

DriftGuard is an Atlassian Forge app built by an individual developer for Atlassian Codegeist 2026. This policy explains what data the app handles and where it is stored.

## What DriftGuard reads
When a user runs a scan, opens the DriftGuard issue panel, project page or Confluence byline, or asks the DriftGuard Rovo agent a question, the app reads:
- Confluence pages in the spaces it is configured to watch (decision blocks, "Decision" sections and action items, including the account IDs of people mentioned and due dates), and
- Jira work items in the project being scanned (summary, description, labels, components, assignee account ID and status).

These reads run **as the user** who triggered them, so DriftGuard only sees content that user is allowed to see. The once-a-day background scan runs as the app and is read-only.

## What DriftGuard stores
DriftGuard stores, in **Forge SQL hosted by Atlassian** inside your Atlassian site's installation:
- the text of harvested decisions and action items, with their source page IDs, titles and links,
- findings (work-item keys, quoted text, confidence and status),
- dismissals, app settings, and an audit log of approved actions (action, Atlassian account ID of the person who approved it, time and result).

DriftGuard does **not** send data to any external server, does not use third-party analytics, and does not use external AI models. It qualifies for Atlassian's "Runs on Atlassian" program. Personal data is limited to Atlassian account IDs that already exist in your site.

## What DriftGuard changes
DriftGuard only writes to Jira or Confluence after a person explicitly approves the change (a confirmation dialog in Jira, or a confirmed request in Rovo chat). Writes run as that person and are recorded in the audit log. "Load demo data" creates clearly labelled Northwind demo content only when a person confirms it.

## Retention and deletion
Data stays in your site's DriftGuard storage until the app is uninstalled. Uninstalling DriftGuard removes the app and its Forge storage according to Atlassian's Forge data-retention rules.

## Contact
Questions: jeevananthan.p@techjays.com

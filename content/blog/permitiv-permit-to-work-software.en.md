Permit to work software replaces the paper form that authorises dangerous jobs: hot work, confined-space entry, work on live systems. Buying it is easy to get wrong, because a digital copy of the paper form changes very little. The value is in what paper cannot do: check preconditions automatically, show every active permit in one place, and keep a record that can be verified later.

This guide lists what good permit to work software must do, the questions to ask any vendor, and where our own product, Permitiv, stands today.

## What a permit-to-work system has to guarantee

A permit defines the job, the location, the hazards, the precautions and who approved it. The UK HSE guidance on permit-to-work systems ([HSG250](https://www.hse.gov.uk/pubns/books/hsg250.htm)) is a good neutral reference for the process itself. Software does not change the process; it changes how reliably it is followed.

On paper, three things break most often:

- **Preconditions are copied, not checked.** A gas reading is written down by hand; nobody compares it with the limit at the moment the permit activates.
- **Conflicts are invisible.** Two permits for the same equipment, or a hot-work permit next to an open confined space, only show up if someone remembers.
- **The record is hard to trust.** After an incident, the timeline is rebuilt from handwriting and binders.

## Permit to work software: 10 questions to ask a vendor

| # | Question | What a good answer looks like |
|---|---|---|
| 1 | Which checks are automatic? | Gas limits, isolations and worker certifications are validated before activation |
| 2 | Who makes the safety decision? | Deterministic rules plus a named human signature, never a model output |
| 3 | Can the audit log be altered? | Append-only, each record linked to the previous one, verifiable |
| 4 | Does it show conflicts between permits? | Same equipment or area flagged before approval |
| 5 | Does it work with poor connectivity? | Field use on phones and tablets is designed for it |
| 6 | Are certifications linked to people? | An expired certificate blocks the permit, not just a warning |
| 7 | Where does the data live? | Hosted, or self-hosted on your own servers if required |
| 8 | Is each organisation isolated? | Hard tenant isolation, tested, not just a filter in the UI |
| 9 | Can you start small? | Modules switch on separately |
| 10 | Can you export everything? | Full export of permits and history in an open format |

Questions 2 and 3 deserve the most time. A system that lets an AI assistant "approve" a confined-space entry, or lets an administrator quietly edit history, is worse than paper, because it looks trustworthy.

![Abstract isometric illustration of a sealed deterministic core with an assistant ring orbiting outside it, a digital permit to work where AI never makes the safety call](/images/blog/permitiv-permit-to-work-software/mid.webp)

## Where AI belongs in a digital permit to work

AI is useful around the permit: drafting a permit from a template, summarising a shift, finding the procedure for a task, answering "what is still blocking this job". It does not belong inside the decision. Whether a gas reading is within limits, whether a certificate is valid, whether a permit can activate: those should be rules a safety engineer can read, and a person signs the result.

That is the boundary we set for Permitiv on day one.

## Where Permitiv stands

[Permitiv](/en/products/permitiv) is GEMBA IT's platform for industrial operations: shift planning, check-in and check-out, digital permits (permit-to-work, hot work, confined space), inventory, an integrated office and an AI assistant. It is **in development**; development started in July 2026.

What exists is the foundation, built before any business feature:

- multi-tenant core with hard isolation between organisations (the same class of problem we wrote about in [PostgreSQL row level security for multi-tenant apps](/en/blog/postgres-rls-leaks-between-tenants-pool));
- an append-only audit log in which every record is cryptographically chained to the previous one;
- security audits of that foundation.

Two decisions are fixed: the AI assistant never makes a safety call, and companies can run the platform on their own infrastructure (a self-hosted Docker edition) so operational data stays with them. There is no public release date, and we will not invent one. Details and updates are on [permitiv.com](https://permitiv.com).

## What to do tomorrow

- Pick three recent permits and list which preconditions were checked by a person copying numbers.
- Run the ten questions above against your current system or any vendor you are considering.
- Ask for a demonstration of the audit log: change something, then show how the change is visible.
- Decide where your permit data must live before you compare prices.

## FAQ

### What is permit to work software?

Software that creates, approves, activates and closes work permits digitally, checks preconditions such as gas tests and certifications, and keeps a searchable, verifiable record.

### Can AI approve a permit?

It should not. AI can prepare drafts and answer questions; the activation should depend on readable rules and a named human signature.

### Is Permitiv available today?

Not yet. The foundation is built and security-tested and the first modules are in development. Follow progress on permitiv.com.

# Emergency access

Use this procedure when an incident needs an operator who has no assignment. Emergency access uses
the normal invitation, so it has the same second factor, journal and revocation as any other access.
There is no hidden account and no shared password.

## Before an incident

- Keep at least two Owners in different locations, each with a second factor and saved recovery
  codes. Zaytra does not allow the last active Owner to be removed.
- Name the people who may receive emergency access and check that they have a platform account with a
  second factor.
- Rehearse the procedure twice a year.

## Grant

1. The requester opens an incident with the reason, the needed role and the expected duration.
2. An Owner who is not the requester approves it and invites the person in **Ops → Operators**.
   - Use the lowest role that solves the incident. Prefer Admin to Owner.
   - Set the purpose to the incident reference and a short reason, without personal data.
   - Choose 8 hours. Use 24 hours only if the incident lasts longer than a shift.
3. The recipient enters the invitation code in the Admin profile and signs in to Ops. Every change in
   Ops needs a sign-in of the last ten minutes.
4. The Owner tells the security owner about the grant through another channel.

If the only reachable Owner is the requester, that person records this in the incident and the
security owner reviews every action after it.

## Loss of all Owners

`zaytra iam bootstrap-owner` works only once, on a new installation. If no Owner can sign in, first
use the recovery codes. If that fails, treat it as a recovery: two people from platform operations
make a reviewed change in the IAM database, and the security owner is present. Record the statement,
the approvers and the result.

## Return

1. Revoke the assignment as soon as the incident ends. Do not wait for its expiry. Revocation closes
   the operator's sessions.
2. Within two working days the security owner reviews the actions of the assignment in the Ops audit
   journal: the invitation, the acceptance, each command and the revocation.
3. Compare them with the incident. Give each action without a reason an owner and a date. A temporary
   Owner can invite other operators, so check every invitation that this person issued.
4. Attach the result to the incident. If the same person needs emergency access again, consider a
   regular assignment.

# Collab: accept waiting invites when an invited channel is opened

Approved 2027-01-01.

**Intent.** The user invites their own channels from one channel. When they later open an invited
channel, its waiting collab requests should be accepted without going back to the channel that
sent them.

**Goals**
- One switch, for every channel, at the top of Tools → Collab, there before the video list is read. Off at first.
- On: opening Studio on an invited channel opens each waiting invite link in turn, accepts every request, then returns to the page it was on.
- Below the switch, per inviting channel: how many videos wait, and "Accept now" (works with the switch off).
- Waits for uploads and other jobs, and for a quiet page. Stop works as it does for the accept round.
- Each batch of invites is tried once by itself. What YouTube did not confirm stays listed, for "Accept now".

**Non-goals.** Invites this extension did not send from this Chrome profile (their link still works as
before). Switching channels. Accepting with Settings' "Auto-accept channel permission invites" off.

**Anti-goals.** Moving the page while something is being edited; reopening a link for ever.

**Approaches**
1. *(picked)* Work the waiting invites out from the stored links and results of the channels that invited, and reuse the accept round.
2. Look for requests in Studio itself: covers strangers' invites, but no reliable place to find them is confirmed.
3. A button only: does not do what was asked.

**Left to the builder** (calls made)
- "Quiet page": the dashboard, Content or Analytics; no dialog, no focused text field, no ticked videos.
- A batch is new when one of its videos was invited after the last automatic try for that pair of channels.
- A visit round never switches channel: on another channel it ends.

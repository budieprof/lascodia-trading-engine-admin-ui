# Engine spec: a submission id on `POST order/oco`

Status: proposed, not built. Read against engine `d60787bc2`. No migration.

## Why

`POST trade-signal/manual` carries a `submissionId`: a repeat of the same ticket returns the first result and places
nothing. `POST order/oco` has none, so when its answer is lost nobody can safely repeat the pair. The console can only hold
a repeat back for a time and ask the person to check MT5.

Two defects in the same handler (`Application/Orders/Oco/OcoCommands.cs`) should be fixed in the same change:

1. **A pair is never held for four-eyes approval.** `FourEyesGate` judges only the outermost request. The legs are sent
   from inside the pair's handler, so an enabled `order.manual.live` policy that holds a single live ticket lets the same
   order through as an OCO pair.
2. **One leg can be left working alone.** Only a leg that is _refused_ is handled. If sending leg 2 _throws_ (database,
   timeout), leg 1 stays and no `OcoGroup` links it. Also, `WithdrawAsync` only logs a failed withdrawal, while the answer
   still says "Leg 1 was withdrawn again".

## Command

```csharp
public sealed class CreateOcoOrderCommand : IRequest<ResponseData<OcoCreateResultDto>>, IResourceAuthorizedRequest
{
    /// <summary>One UUID per confirmed pair, reused on every repeat of exactly that pair.</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Guid? SubmissionId { get; set; }

    [JsonIgnore, ApprovalCarried]   // was [JsonIgnore]: an approved replay must keep the requester
    public string? RequestedBy { get; set; }
    // AccountId and Legs unchanged
}
```

`OcoCreateResultDto` gains `Guid? SubmissionId`, set on every answer with data. A client learns from it that this engine
honours the id; an older engine ignores the unknown field and never echoes it.

## The order type as clicked

A pending price the market has passed turns a buy limit into a buy stop. `SubmitManualTradeCommand.TicketEntryType` guards
only a four-eyes replay: it is `[JsonIgnore]`, so a value in the HTTP body is dropped, and the pair's handler does not pass
it to the legs. The ladder checks the price itself just before sending; only the engine can close the time after that.

- Add `EntryOrderType? ExpectedEntryType` to `ManualTradeRequest`, bound from the body and `WhenWritingNull`, so that a
  ticket without it keeps its digest. It is only ever compared, never used as the type.
- `SubmitManualTradeCommandHandler`: refuse with the existing "no longer on the requested side" text when it is set and
  differs from the type worked out from the quote.
- Pair: check both legs right after the previews, before anything is sent, and pass it on to each
  `SubmitManualTradeCommand`. It is part of the pair's endpoint digest.
- Validator: `Limit` or `Stop` with an entry price, null or `Market` without.
- Tests: a ticket and each leg of a pair, with the quote moved across the price between the click and the submit: refused,
  and no signal is created.

## Validator

- `SubmissionId`, when present, is not `Guid.Empty`. Refusal: `-11`, "A nonempty submissionId UUID is required. Reuse it
  for repeats of this pair."
- Release 2 (see Rollout): required, checked in `OrderController.CreateOco` as `TradeSignalController.SubmitManual` does.
- A leg with any of `ExecutionAlgorithm`, `AlgoDurationSeconds`, `AlgoSlices`, `AlgoDisplayQuantity` is refused, except
  `ExecutionAlgorithm` "Direct". Today these are dropped silently.

## Idempotency rule

Reuse the receipt logic of `ManualTradeSubmissions.RunAsync`. Take its claim / record / replay part out into a shared
helper; the manual ticket's key and endpoint digests must stay byte-identical, or stored receipts stop matching.

| Part           | Value                                                                                                           |
| -------------- | --------------------------------------------------------------------------------------------------------------- |
| Row            | `ProcessedIdempotencyKey`, `ExpiresAt` = max; the existing prefix keeps it out of EA reads, writes and clean-up |
| Key            | `manual:v1:` + SHA-256 of `{ tenant, actor, kind: "oco", AccountId, SubmissionId }`                             |
| Endpoint       | `order/oco:` + SHA-256 of `{ AccountId, Legs }`, both legs normalised, in the order sent                        |
| Status         | 0 dispatching, 202 held for approval, 200 answered                                                              |
| Stored outcome | `{ Accepted, Code, GroupId, Leg1Signal, Leg2Signal }`. No ticket, preview or balance                            |

Without a `SubmissionId` the handler runs as today, with no receipt.

- Normalise before hashing: account id and `Live` on both legs, symbol trimmed and upper case, direction `Buy` / `Sell`,
  algorithm null. Today the handler does part of this later; move it to the start. It must give the same result when run
  twice, because the approval hash is taken after it.
- Actor and permission are resolved as for the manual ticket: the approval's requester on a replay, otherwise the signed-in
  principal, with `orders.create` checked again on the account before a receipt is read.
- The unique insert, not a lock, decides who owns the first attempt.
- The two inner `SubmitManualTradeCommand`s keep `SubmissionId = null`: the pair's receipt covers both.

## Handler order

1. Normalise. Look up or claim the receipt. An existing one is answered from the table below and nothing else runs,
   **including the `Enabled` switch and the previews**: a repeat must not be judged again.
2. The switch, then both previews, as today.
3. **New:** one four-eyes demand for the pair, before any leg is sent: kind `ManualLiveOrder`, permission `OrdersCreate`,
   the account, `Request` = this command, a summary naming both legs. Measure each leg as the ticket does
   (`ManualTicketNotional`) and pass the larger, since only one leg is meant to fill; if either is unknown pass null, which
   never escapes a threshold. The legs do not ask again, being nested.
4. Send leg 1, then leg 2, then insert `OcoGroup`, as today.
5. **New:** if anything throws after leg 1 was created and before the group is saved, withdraw the known legs with a token
   that is not the request's, then rethrow. The receipt stays at 0: leg 2 may have been stored before the error.
6. **New:** `WithdrawAsync` returns whether it succeeded. If it did not, the answer names the signal: "Leg 1 (signal 123)
   could not be withdrawn and may still be working. Cancel it now." Audit it as `NeedsAttention`.
7. Record the outcome. If the receipt cannot be written the request fails and stays unresolved, as for the ticket.

An approved replay runs steps 1 to 7 once: the receipt moves from 202 to 0 in one conditional update, and only for the
matching approval id. Generalise the approval check at the top of `RunAsync`, which hashes a `SubmitManualTradeCommand`.

## Answers to a repeat (same `submissionId`)

| First attempt                            | Answer                                                                                                                                     | Code              |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| Pair created                             | `status: true`, `group` read **now** (it may be filled or closed), `previews: []`, "Existing submission: OCO 45. No new pair was created." | `00`              |
| Refused                                  | `status: false`, `data: null`, "The original pair was refused. No new pair was submitted."                                                 | the original code |
| Different legs or prices, same id        | `status: false`, "This submissionId belongs to a different pair. Check the original before placing a new one."                             | `-409-ticket`     |
| Still running, or outcome never recorded | `status: false`, "Submission outcome unknown. Check your approvals, signals, orders and pairs before submitting again."                    | `-409-submission` |
| Waiting for approval                     | HTTP 202, the same approval id                                                                                                             | `-202-approval`   |
| Approval expired, refused or withdrawn   | `status: false`, "…This pair was not placed."                                                                                              | `-11`             |
| Created, but its `OcoGroup` row is gone  | as "outcome unknown"                                                                                                                       | `-409-submission` |

`-409-submission` is not a refusal: the pair may exist. A refused pair needs a new UUID to be tried again.

## Tests

In `CreateOcoOrderTests`, following `ManualTradeSubmissionTests` (real unique index):

- a repeat after success returns the same group with two signals in total, also with the switch turned off in between
- two concurrent first attempts create one pair
- a repeat after a refusal replays it, though the gate would now pass
- changed price, stop, target or swapped legs: `-409-ticket`
- the same UUID from another person, organisation or account is a separate submission; without `orders.create` it is denied
- leg 2 throws: leg 1 is withdrawn, the receipt is unresolved, a repeat gives `-409-submission` and sends nothing
- a failed withdrawal is stated in the answer
- four-eyes through the real pipeline: an enabled policy holds the pair before any signal exists; the approved replay
  creates one linked pair, once; expiry or refusal places nothing; below the threshold nothing is held
- a manual ticket's key and endpoint digests are unchanged (golden values)

## Rollout

1. Engine: `submissionId` optional. Items 1 and 2 under "Why" apply to every pair, with or without an id. **This changes
   live trading behaviour** where a live manual order policy is enabled: pairs start to need approval.
2. Console (only the ladder sends pairs): `expectedEntryType` on every ticket and leg; one UUID per confirmed pair, kept with the hold and reused on a repeat. The ladder's
   hold (four minutes for a pair) stays unless the engine has echoed the id, and `-409-submission` never ends it.
3. Engine: `submissionId` required over HTTP, once no other client sends pairs without it.

Update `docs/api/manual-trading-api.md`, which now says internal OCO legs need no id: still true, but the pair has its own.

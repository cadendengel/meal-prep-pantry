# Rollback: put the last good Meal Prep Pantry back

Use Git Bash, in one window (later steps reuse `GOOD`). **First**, open the live site, view the page source
(Ctrl+U) and write down the two file names `/assets/index-….js` and `/assets/index-….css`.

## 1. Which version

This lists Production deployments, newest first: short commit, date, state, full commit. It only reads.
```bash
R=repos/cadendengel/meal-prep-pantry
gh api "$R/deployments?environment=Production&per_page=10" --jq '.[] | "\(.id) \(.sha) \(.created_at)"' |
while read -r id sha date; do
  echo "${sha:0:7} $date $(gh api "$R/deployments/$id/statuses" --jq '.[0].state') $sha"
done
```
Find the bad one (usually the top line). The good one is the next line below it that says `success`.
The list shows what was built; the Vercel tile says what is live. Keep the good one's full commit:
```bash
GOOD=paste-the-full-commit-here
```
## 2. Put it back

### Fast way (minutes; does not fix `main`)

1. Vercel dashboard, the project's Overview, **Production Deployment** tile: **Instant Rollback**.
2. Pick the previous deployment, check that its commit is `GOOD`, **Continue**, **Confirm Rollback**.

- The free (Hobby) plan can only go back to the previous production deployment. If that is not `GOOD`, skip this.
- Nothing is rebuilt. Environment variables stay as that build had them.
- **Vercel then stops giving new pushes the live address** until someone promotes a deployment:
  **Manage** on the same tile, pick the deployment, **Confirm**.
  ([Vercel's page](https://vercel.com/docs/instant-rollback), read 2026-12-22.)

### Lasting way (always needed: `main` still has the bad code)

1. If the daily release could run first (seen around 12:05 UTC, 2026-12-22), turn on the factory board's
   **Paused** switch (top bar). Never force-push `main`; it refuses.
2. Make the rollback branch in a fresh clone:
```bash
git clone https://github.com/cadendengel/meal-prep-pantry.git meal-prep-rollback
cd meal-prep-rollback
git switch -c "rollback-${GOOD:0:7}" origin/main
git log --oneline "$GOOD"..origin/main     # what you are undoing
git restore --source="$GOOD" --staged --worktree -- . ':(exclude).claude' ':(exclude)docs'
git diff --cached --stat                   # read it: these files go back to GOOD
git commit -m "fix: roll back to ${GOOD:0:7}"
```
**One known bad card?** Reverting its commit is enough: instead of the `git restore`, `git diff` and `git commit`
lines, run this with its commit from the `git log` line (on a conflict, `git revert --abort` and use those lines):
```bash
git revert --no-edit paste-the-bad-commit-here
```
A hotfix card on `dev` is **not** a rollback: it releases everything waiting on `dev`.

3. Open the pull request into `main` and squash merge once the `test` check is green (if no check is listed yet,
   run `gh pr checks --watch` again):
```bash
git push -u origin HEAD
gh pr create --base main --title "fix: roll back to ${GOOD:0:7}" --body "Puts the app back to $GOOD."
gh pr checks --watch
gh pr merge --squash --delete-branch
```
4. If you used the fast way, promote the new deployment once Vercel has built it (**Manage**, pick it, **Confirm**).
5. Turn **Paused** off. The factory merges `main` into `dev` by itself.

**That merge also takes the undone changes out of `dev`**, so the next release will not bring them back. To get
them back with a fix, add a card on `dev` that runs `git revert` on the rollback's commit on `main`, then fixes the bug.

## 3. Check it worked

1. The Vercel Production Deployment tile shows the expected commit (`GOOD`, or the rollback commit on `main`).
2. In the live page source, the `index-….js` name differs from the one you wrote down (the `.css` name for a
   style-only change). If only server code (`api/`) was bad, neither may change: go by the tile.
3. Sign in, then open the dashboard, one meal and the items list.

## 4. What saved data makes harder

- **A rollback never changes MongoDB.** Whatever the bad release saved stays saved.
- **Older code strips meals.** Saving a meal replaces its whole ingredient list. Code from before commit `c82e8b6`
  (2026-12-20) drops each row's item link (`itemId`) and backup items (`backupItemIds`) from every meal saved while
  it is live. Going forward again does not bring them back, nor any other newer row field. Check `GOOD` (in the clone):
```bash
git merge-base --is-ancestor c82e8b6 "$GOOD" && echo "keeps item links" || echo "STRIPS item links"
```
- Indexes are created on first use and stay. Older code ignores the `products` and `krogerCache` collections.
- A rollback does not undo `migrate:items`. Its undo: unset `itemId` on the rows its report listed and delete the
  items it created.
- **The free Atlas cluster has no backup to restore from** (MongoDB offers it only as a private preview, read
  2026-12-22). If the data itself is wrong, export it before changing anything: `mongodump` takes the whole
  database; the app's Settings export covers only the signed-in account.

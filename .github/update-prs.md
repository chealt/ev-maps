# Resolve Conflicts in This Pull Request

`main` changed after this pull request was opened, and its branch now
conflicts with it. The pull request's branch is checked out, and the pull
request and the conflicting files are below. You can read, search and edit
the files, and run commands such as `git` and `bun run`.

Rebase the branch: `git rebase origin/main`. For each commit the rebase
stops at, resolve every conflict so the result keeps the intent of both
sides, `git add` the files and `GIT_EDITOR=true git rebase --continue`,
until it finishes. Read the commits and files on both sides when the right
resolution isn't obvious.

- Keep both sides of lists both added to (translations, `serverPages`,
  fixture exports, tests, sections). Where test hunks interleave, take
  `main`'s file and add the pull request's tests back.
- For `bun.lock`, take `main`'s file, resolve the `package.json` files, then
  run `bun install --ignore-scripts`.
- Leave no `<<<<<<<`, `=======` or `>>>>>>>` lines, and no `*.orig` files.
- Check that `git diff origin/main --stat` has only the pull request's
  change.

Never merge `main` into the branch, and never leave the rebase unfinished:
if you can't resolve it, run `git rebase --abort` and say so in your reply.

After the rebase, run `bun run format`, and `bun run lint:md` when you
changed Markdown. Don't run the full tests: the pull request's checks run
again on what the workflow pushes.

Apart from the commits the rebase makes, don't commit, and never push or
comment: leave other changes in the working tree, and the workflow commits
and pushes them. End your reply with a short summary of the resolution: it
becomes a comment on the pull request.

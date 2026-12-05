#!/bin/sh
# Fails if any private term from the git-ignored LOCAL-NOTES.md appears in a tracked file,
# or if anything under Payroll/ is tracked. Run before every push to the public repo.
set -eu
cd "$(dirname "$0")/.."
notes=LOCAL-NOTES.md
[ -f "$notes" ] || { echo "check-public: $notes missing (it is local-only); cannot check" >&2; exit 2; }
git check-ignore -q "$notes" || { echo "check-public: $notes is not git-ignored" >&2; exit 2; }
if git ls-files | grep -q '^Payroll/'; then echo "check-public: Payroll/ is tracked" >&2; exit 1; fi
terms=$(sed -n '/<!-- terms -->/,/<!-- \/terms -->/p' "$notes" | sed '1d;$d' | sed '/^[[:space:]]*$/d')
status=0
printf '%s\n' "$terms" | while IFS= read -r t; do
  if git grep -n -i -F -e "$t" -- . >/dev/null 2>&1; then
    echo "check-public: a private term (line '$t' of $notes) appears in:" >&2
    git grep -l -i -F -e "$t" -- . >&2
    exit 1
  fi
done || status=1
[ "$status" -eq 0 ] && echo "check-public: OK ($(printf '%s\n' "$terms" | wc -l | tr -d ' ') terms, $(git ls-files | wc -l | tr -d ' ') tracked files)"
exit "$status"

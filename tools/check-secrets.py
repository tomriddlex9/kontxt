"""Small repository guard; CI additionally uses a maintained secret scanner."""
import re
import subprocess
import sys
from pathlib import Path

staged = '--staged' in sys.argv
cmd = ['git', 'diff', '--cached', '--name-only', '--diff-filter=ACMR'] if staged else ['git', 'ls-files', '--cached', '--others', '--exclude-standard']
paths = subprocess.check_output(cmd, text=True).splitlines()
patterns = [re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----'), re.compile(r'\bAKIA[0-9A-Z]{16}\b')]
failed = []
for name in paths:
    path = Path(name)
    if name.startswith(('.local/', 'node_modules/')) or not path.is_file():
        continue
    if path.name == '.env' or path.name.endswith('.pem') and 'private' in path.name:
        failed.append(name)
        continue
    try:
        data = subprocess.check_output(['git', 'show', ':'+name]).decode() if staged else path.read_text()
    except (UnicodeError, OSError):
        continue
    if any(pattern.search(data) for pattern in patterns):
        failed.append(name)
if failed:
    print('Potential secrets in: '+', '.join(failed), file=sys.stderr)
    raise SystemExit(1)
print('Secret guard passed.')

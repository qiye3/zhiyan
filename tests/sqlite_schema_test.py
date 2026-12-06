"""Verify schema 1 using Python SQLite; native transaction tests live in Rust."""
from pathlib import Path
import json
import sqlite3

root = Path(__file__).resolve().parents[1]
database = sqlite3.connect(':memory:')
database.execute('PRAGMA foreign_keys=ON')
database.executescript((root / 'src-tauri/migrations/001_initial.sql').read_text())
assert database.execute('PRAGMA user_version').fetchone() == (1,)

with database:
    database.execute('INSERT INTO nodes VALUES (?,?,?,?,?,?,?,?)', (
        'child', 'root', 'article', '知识', '## 中文', '初步研究', '{}', 0,
    ))
    database.execute('INSERT INTO nodes VALUES (?,?,?,?,?,?,?,?)', (
        'root', None, 'module', '目录', '', '待研究', '{}', 0,
    ))
    database.execute('INSERT INTO node_revisions VALUES (?,?,?)', (
        'child', 0, json.dumps({'body': '旧版本'}, ensure_ascii=False),
    ))
    database.execute('UPDATE workspace_state SET epoch=1,initialized=1 WHERE singleton=1')

try:
    database.execute('UPDATE nodes SET body_md=? WHERE id=?', ('修改', 'child'))
    database.execute('INSERT INTO nodes VALUES (?,?,?,?,?,?,?,?)', (
        'bad', 'missing', 'article', '错误', '', '待研究', '{}', 0,
    ))
    database.commit()
except sqlite3.IntegrityError:
    # macOS Python 3.9 在延迟外键提交失败后保留事务，需要显式回滚。
    database.rollback()
else:
    raise AssertionError('missing FK accepted')

assert database.execute('SELECT body_md FROM nodes WHERE id=?', ('child',)).fetchone() == ('## 中文',)
assert database.execute('SELECT epoch FROM workspace_state').fetchone() == (1,)
assert database.execute('SELECT count(*) FROM node_revisions').fetchone() == (1,)
database.close()
print('PASS: SQL migration, deferred parent FK, revision table, rollback, epoch')

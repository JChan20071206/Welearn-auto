#!/usr/bin/env python3
# 把 answers.json 转成 SQLite 答案库（answers.db），便于查询与统计
# 用法：python tools/build-db.py [answers.json] [answers.db]
import json
import os
import re
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def norm(s):
    s = (s or '').lower()
    s = re.sub(r"[\u2018\u2019]", "'", s)
    s = re.sub(r"[\u201c\u201d]", '"', s)
    s = re.sub(r"[^a-z0-9'\u4e00-\u9fa5]+", ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'data', 'answers.json')
    dst = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'answers.db')
    data = json.load(open(src, encoding='utf-8'))
    entries = data.get('entries', []) if isinstance(data, dict) else data

    if os.path.exists(dst):
        os.remove(dst)
    con = sqlite3.connect(dst)
    cur = con.cursor()
    cur.executescript('''
        CREATE TABLE answers (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            unit        INTEGER,
            section     TEXT,
            idx         INTEGER,
            prompt      TEXT,
            prompt_norm TEXT,
            answer      TEXT NOT NULL,
            model_key   TEXT,
            origin      TEXT,
            source      TEXT,
            lang        TEXT,
            at          TEXT
        );
        CREATE INDEX idx_unit_section ON answers(unit, section, idx);
        CREATE INDEX idx_prompt_norm ON answers(prompt_norm);
    ''')

    n = 0
    for e in entries:
        if not e.get('answer'):
            continue
        cur.execute(
            'INSERT INTO answers(unit,section,idx,prompt,prompt_norm,answer,model_key,origin,source,lang,at)'
            ' VALUES(?,?,?,?,?,?,?,?,?,?,?)',
            (
                e.get('unit'),
                e.get('section') or '',
                e.get('idx'),
                e.get('prompt') or '',
                norm(e.get('prompt')),
                e.get('answer'),
                e.get('modelKey') or '',
                e.get('origin') or '',
                e.get('source') or '',
                e.get('lang') or 'en',
                e.get('at') or '',
            ),
        )
        n += 1
    con.commit()

    total = cur.execute('SELECT COUNT(*) FROM answers').fetchone()[0]
    print('写入 %s：%d 条' % (dst, total))
    for u, c in cur.execute('SELECT unit, COUNT(*) FROM answers GROUP BY unit ORDER BY unit'):
        print('  U%s  %d 条' % (u, c))
    con.close()


if __name__ == '__main__':
    main()

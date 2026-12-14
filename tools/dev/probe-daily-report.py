#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""探查网络共享上的 TikTok 日报表结构（sheet / 列名 / 前几行）。"""
import json
import sys

from openpyxl import load_workbook

paths = sys.argv[1:]
for source in paths:
    print('=' * 70)
    print('文件:', source)
    try:
        workbook = load_workbook(source, read_only=True, data_only=True)
    except Exception as error:
        print('  打不开:', error)
        continue
    print('工作表:', workbook.sheetnames)
    for sheet_name in workbook.sheetnames:
        sheet = workbook[sheet_name]
        print('')
        print('--- sheet:', sheet_name, '| 尺寸:', sheet.max_row, '行 x', sheet.max_column, '列 ---')
        rows = []
        for index, row in enumerate(sheet.iter_rows(values_only=True)):
            rows.append(['' if cell is None else str(cell)[:40] for cell in row])
            if index >= 5:
                break
        for row_index, row in enumerate(rows):
            compact = [cell for cell in row if cell != '']
            print('  行%d:' % (row_index + 1), compact[:16])
    workbook.close()

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""深度探查 TikTok 日报表：全列名、日期范围、站点/店铺分布、关键指标样例。"""
import json
import sys
from collections import Counter, defaultdict

from openpyxl import load_workbook

source = sys.argv[1]
workbook = load_workbook(source, read_only=True, data_only=True)
print('工作表:', workbook.sheetnames)

# 数据源表：找表头行 + 全列
for sheet_name in ['数据源表', '销售日报']:
    sheet = workbook[sheet_name]
    print('')
    print('=' * 74)
    print('sheet:', sheet_name, '| 行数:', sheet.max_row, '| 列数:', sheet.max_column)
    header_row = None
    header_index = 0
    for index, row in enumerate(sheet.iter_rows(values_only=True)):
        values = ['' if cell is None else str(cell) for cell in row]
        if 'Seller SKU' in values or 'Seller SKU' in ' '.join(values):
            header_row = values
            header_index = index
            break
        if index > 6:
            break
    if not header_row:
        print('  没找到表头')
        continue
    print('表头行号:', header_index + 1)
    print('全部列名:')
    for position, name in enumerate(header_row):
        if name:
            print('  [%d] %s' % (position, name))

    # 统计站点 / 店铺 / 日期范围
    sites = Counter()
    shops = Counter()
    dates = []
    skus = set()
    total_rows = 0
    for index, row in enumerate(sheet.iter_rows(values_only=True)):
        if index <= header_index:
            continue
        values = list(row)
        total_rows += 1
        try:
            site_index = header_row.index('站点')
            sites[str(values[site_index] or '')] += 1
        except ValueError:
            pass
        try:
            shop_index = header_row.index('来源店铺')
            shops[str(values[shop_index] or '')] += 1
        except ValueError:
            pass
        try:
            date_index = header_row.index('Created Time')
            raw = values[date_index]
            if raw:
                dates.append(str(raw)[:10])
        except ValueError:
            pass
        try:
            sku_index = header_row.index('Seller SKU')
            if values[sku_index]:
                skus.add(str(values[sku_index]))
        except ValueError:
            pass
    print('')
    print('数据行数:', total_rows)
    print('站点分布:', dict(sites))
    print('店铺分布:', dict(shops))
    print('SKU 数:', len(skus))
    if dates:
        print('日期范围:', min(dates), '~', max(dates), '| 不同日期数:', len(set(dates)))
workbook.close()

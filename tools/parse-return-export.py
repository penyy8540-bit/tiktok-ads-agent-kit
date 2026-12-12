#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
解析 TikTok Shop 卖家中心「管理退货」导出的表格（xlsx / csv）。

只做一件事：把「订单号 / 售后单号 / 客户备注 / 凭证图片」提取出来，
让面板可以按订单号合并到本地售后单。列名按关键词自动识别，适配中英文表头。

用法：
  python parse-return-export.py <源文件> <输出 json 路径>
"""
import json
import re
import sys


ORDER_KEYS = ['订单号', 'order id', 'order_id', '订单编号', '主订单号']
RETURN_KEYS = ['售后单号', '退货单号', 'return id', 'return_id', '售后编号', '申请单号']
NOTE_KEYS = ['客户备注', '买家备注', '客户留言', '买家留言', '备注', 'remark', 'note', 'comment', 'message', 'customer note']
IMAGE_KEYS = ['凭证', '图片', '照片', 'image', 'photo', 'attachment', 'evidence']
STATUS_KEYS = ['状态', 'status', '售后状态']
REASON_KEYS = ['原因', 'reason']


def norm(value):
    return re.sub(r'\s+', ' ', str(value or '')).strip().lower()


def find_col(headers, keys):
    for index, header in enumerate(headers):
        text = norm(header)
        if not text:
            continue
        for key in keys:
            if key.lower() in text:
                return index
    return -1


def read_csv(path):
    import csv
    for encoding in ('utf-8-sig', 'utf-8', 'gbk', 'latin-1'):
        try:
            with open(path, 'r', encoding=encoding, newline='') as handle:
                rows = list(csv.reader(handle))
            if rows:
                return rows
        except Exception:
            continue
    return []


def read_xlsx(path):
    try:
        from openpyxl import load_workbook
    except Exception as error:
        raise SystemExit('openpyxl 不可用: %s' % error)
    workbook = load_workbook(path, read_only=True, data_only=True)
    sheet = workbook[workbook.sheetnames[0]]
    rows = []
    for row in sheet.iter_rows(values_only=True):
        rows.append(['' if cell is None else cell for cell in row])
    workbook.close()
    return rows


def main():
    if len(sys.argv) < 3:
        print('用法: parse-return-export.py <源文件> <输出 json>', file=sys.stderr)
        return 2
    source, target = sys.argv[1], sys.argv[2]
    rows = read_xlsx(source) if source.lower().endswith(('.xlsx', '.xlsm')) else read_csv(source)
    if not rows:
        print(json.dumps({'ok': False, 'error': '文件为空或无法读取'}))
        return 0

    # 前 10 行里找表头（导出表常带标题行）
    header_index = 0
    headers = rows[0]
    for candidate in range(min(10, len(rows))):
        row = rows[candidate]
        if find_col(row, ORDER_KEYS) >= 0 and (find_col(row, RETURN_KEYS) >= 0 or find_col(row, NOTE_KEYS) >= 0):
            header_index = candidate
            headers = row
            break

    col_order = find_col(headers, ORDER_KEYS)
    col_return = find_col(headers, RETURN_KEYS)
    col_note = find_col(headers, NOTE_KEYS)
    col_image = find_col(headers, IMAGE_KEYS)
    col_status = find_col(headers, STATUS_KEYS)
    col_reason = find_col(headers, REASON_KEYS)

    records = []
    for row in rows[header_index + 1:]:
        if not row:
            continue

        def cell(index):
            if index < 0 or index >= len(row):
                return ''
            return row[index]

        order_id = re.sub(r'\D', '', str(cell(col_order) or ''))
        return_id = re.sub(r'\D', '', str(cell(col_return) or ''))
        note = str(cell(col_note) or '').strip()
        if not order_id and not return_id:
            continue
        images = []
        raw_image = str(cell(col_image) or '')
        for match in re.findall(r'https?://[^\s,;"\']+', raw_image):
            images.append(match)
        records.append({
            'orderId': order_id,
            'returnId': return_id,
            'note': note,
            'images': images,
            'status': str(cell(col_status) or '').strip(),
            'reason': str(cell(col_reason) or '').strip(),
        })

    result = {
        'ok': True,
        'headers': [str(item) for item in headers],
        'columns': {
            'order': col_order,
            'return': col_return,
            'note': col_note,
            'image': col_image,
            'status': col_status,
            'reason': col_reason,
        },
        'total': len(records),
        'withNote': len([item for item in records if item['note']]),
        'withImage': len([item for item in records if item['images']]),
        'rows': records,
    }
    with open(target, 'w', encoding='utf-8') as handle:
        json.dump(result, handle, ensure_ascii=False)
    print(json.dumps({'ok': True, 'total': result['total'], 'withNote': result['withNote'], 'withImage': result['withImage']}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())

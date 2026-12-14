#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
解析 TikTok 日报表（TikTok日报表_结果.xlsx）的「数据源表」sheet。

这张表是 SKU × 天的完整 P&L 模型：
  收入：含税/不含税销售额
  成本：CIF、基准采购成本、基准头程成本、尾程、预估仓储、杂费、汇损、预估退款
  营销：广告花费/GMV、达人佣金/GMV、机构佣金/GMV、送样费用、智能营销费用
  结果：毛利、毛利率、广告ROI、广告账户产品净利率、达人净利/ROI、机构净利/ROI

输出 JSON 到指定路径；同时在 stdout 打一行摘要。

用法：python parse-profit-report.py <xlsx> <输出 json>
"""
import json
import re
import sys

from openpyxl import load_workbook

# 表头 → 字段名（顺序即输出键）
FIELD_MAP = {
    '站点': 'site',
    '来源店铺': 'shop',
    '币种': 'currency',
    'Created Time': 'day',
    'Seller SKU': 'sku',
    '客单价_USD': 'aovUsd',
    '不含税销售额_USD': 'revenueExTax',
    '含税销售额_USD': 'revenueIncTax',
    'CIF': 'cif',
    '基准采购成本': 'purchaseCost',
    '基准头程成本': 'firstLegCost',
    '尾程': 'lastMile',
    '预估仓储': 'storage',
    '广告GMV': 'adGmv',
    '达人GMV': 'affiliateGmv',
    '自然GMV': 'organicGmv',
    'Quantity': 'qty',
    '寄样数量': 'sampleQty',
    '广告出单': 'adOrders',
    '联盟数量': 'affiliateOrders',
    '杂费': 'miscFee',
    '汇损': 'fxLoss',
    '预估退款': 'refundEstimate',
    '智能营销费用': 'smartMarketing',
    '平台佣金_USD': 'platformCommission',
    '达人佣金_USD': 'affiliateCommission',
    '广告花费_USD': 'adSpend',
    '广告ROI': 'adRoi',
    '广告账户产品净利率': 'adNetMargin',
    '送样费用': 'sampleCost',
    '达人ROI': 'affiliateRoi',
    '达人净利': 'affiliateNet',
    '毛利': 'grossProfit',
    '毛利率': 'grossMargin',
    '机构件数': 'agencyOrders',
    '机构佣金_USD': 'agencyCommission',
    '机构GMV': 'agencyGmv',
    '机构净利': 'agencyNet',
    '机构ROI': 'agencyRoi',
}

TEXT_FIELDS = {'site', 'shop', 'currency', 'sku'}


def to_number(value):
    """转成有限浮点数；Infinity / NaN（除零产生）一律归零，否则 JSON 不合法。"""
    number = _to_number_raw(value)
    if number != number or number in (float('inf'), float('-inf')):
        return 0.0
    return number


def _to_number_raw(value):
    if value is None:
        return 0.0
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(',', '').replace('¥', '').replace('$', '')
    if text in ('', '-', '—', 'None'):
        return 0.0
    try:
        return float(text)
    except ValueError:
        return 0.0


def to_day(value):
    """Created Time 统一成 YYYY-MM-DD。"""
    if value is None:
        return ''
    text = str(value).strip()
    match = re.match(r'(\d{4})-(\d{2})-(\d{2})', text)
    if match:
        return '%s-%s-%s' % match.groups()
    match = re.match(r'(\d{4})/(\d{1,2})/(\d{1,2})', text)
    if match:
        year, month, day = match.groups()
        return '%s-%02d-%02d' % (year, int(month), int(day))
    return text[:10]


def main():
    if len(sys.argv) < 3:
        print('用法: parse-profit-report.py <xlsx> <输出 json>', file=sys.stderr)
        return 2
    source, target = sys.argv[1], sys.argv[2]
    workbook = load_workbook(source, read_only=True, data_only=True)
    if '数据源表' not in workbook.sheetnames:
        print(json.dumps({'ok': False, 'error': '缺少「数据源表」sheet，实际: %s' % workbook.sheetnames}, ensure_ascii=False))
        return 0
    sheet = workbook['数据源表']

    header = None
    header_index = 0
    column_index = {}
    for index, row in enumerate(sheet.iter_rows(values_only=True)):
        values = ['' if cell is None else str(cell).strip() for cell in row]
        if 'Seller SKU' in values and 'Created Time' in values:
            header = values
            header_index = index
            column_index = {FIELD_MAP[name]: position for position, name in enumerate(values) if name in FIELD_MAP}
            break
        if index > 8:
            break
    if header is None:
        print(json.dumps({'ok': False, 'error': '没找到表头（需要含 Seller SKU / Created Time 的行）'}, ensure_ascii=False))
        return 0

    missing = [name for name in FIELD_MAP if name not in header]
    records = []
    for index, row in enumerate(sheet.iter_rows(values_only=True)):
        if index <= header_index:
            continue
        values = list(row)
        record = {}
        empty = True
        for field, position in column_index.items():
            raw = values[position] if position < len(values) else None
            if field == 'day':
                record[field] = to_day(raw)
                if record[field]:
                    empty = False
            elif field in TEXT_FIELDS:
                record[field] = '' if raw is None else str(raw).strip()
                if record[field]:
                    empty = False
            else:
                record[field] = to_number(raw)
                if record[field]:
                    empty = False
        if empty or not record.get('sku') or not record.get('day'):
            continue
        records.append(record)
    workbook.close()

    days = sorted({item['day'] for item in records})
    summary = {
        'ok': True,
        'total': len(records),
        'skus': len({item['sku'] for item in records}),
        'days': days,
        'sites': sorted({item['site'] for item in records if item['site']}),
        'shops': sorted({item['shop'] for item in records if item['shop']}),
        'missingColumns': missing,
        'revenueExTax': round(sum(item['revenueExTax'] for item in records), 2),
        'grossProfit': round(sum(item['grossProfit'] for item in records), 2),
        'adSpend': round(sum(item['adSpend'] for item in records), 2),
        'qty': round(sum(item['qty'] for item in records), 2),
    }
    with open(target, 'w', encoding='utf-8') as handle:
        json.dump({'summary': summary, 'rows': records}, handle, ensure_ascii=False, allow_nan=False)
    print(json.dumps(summary, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())

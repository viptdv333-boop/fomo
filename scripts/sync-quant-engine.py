"""Vendor only pure strategy calculations, preserving causal batch hooks for charts."""
from pathlib import Path
import argparse
import hashlib
import json
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def replace(text, old, new):
    if text.count(old) != 1:
        raise ValueError('Source changed; review adapter: '+old[:90])
    return text.replace(old, new, 1)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--source',type=Path,required=True)
    args=parser.parse_args()
    target=ROOT/'server/algobots/vendor'
    modules=['entry_indicators.py','quant_strategies.py','quant_entry_filters.py','quant_momentum.py','quant_elder.py']
    hashes={}
    for name in modules:
        raw=(args.source/'core'/name).read_bytes()
        text=raw.decode('utf-8').replace('\r\n','\n')
        hashes[name]=hashlib.sha256(text.encode('utf-8')).hexdigest()
        if name=='quant_entry_filters.py':
            text=replace(text,'def features(bars, atr):','def features(bars, atr, *, _widths=None):')
            text=replace(text,"widths = [4*pstdev(c[i-19:i+1])/mean(c[i-19:i+1]) for i in range(19, len(c))]",
                         "widths = [4*pstdev(c[i-19:i+1])/mean(c[i-19:i+1]) for i in range(19, len(c))] if _widths is None else _widths[-50:]")
        if name=='quant_strategies.py':
            text=replace(text,"if seconds not in (900, 3600, 14400):\n        raise ValueError('Стратегии используют только 15м, 1ч и 4ч')",
                         "if not isinstance(seconds, int) or not 60 <= seconds <= 86400:\n        raise ValueError('Индикаторы поддерживают временные свечи от 1м до 1Д')")
            text=replace(text,'session_windows=(), exit_level=None):','session_windows=(), exit_level=None, _prepared=None):')
            text=replace(text,'bars = closed_bars(rows, seconds, now)','bars = closed_bars(rows, seconds, now) if _prepared is None else _prepared["bars"]')
            text=replace(text,"c = [b['c'] for b in bars]","c = [b['c'] for b in bars] if _prepared is None else _prepared['closes']")
            start=text.index('    gains = [None]')
            end=text.index('    rsi = ',start)
            text=text[:start]+'    if _prepared is None:\n'+''.join('    '+line+'\n' for line in text[start:end].splitlines())+"    else:\n        gain, loss = _prepared['gain'], _prepared['loss']\n"+text[end:]
            start=text.index('    tr = [None]')
            end=text.index('    if not atr',start)
            text=text[:start]+'    if _prepared is None:\n'+''.join('    '+line+'\n' for line in text[start:end].splitlines())+"    else:\n        atr = _prepared['atr']\n        atr_series = [_prepared['previous_atr'], atr]\n"+text[end:]
            text=replace(text,"sessions = defaultdict(list)\n    for b in bars:\n        sessions[datetime.fromtimestamp(b['t'], MSK).date()].append(b)",
                         "sessions = _prepared['sessions'] if _prepared is not None else defaultdict(list)\n    if _prepared is None:\n        for b in bars:\n            sessions[datetime.fromtimestamp(b['t'], MSK).date()].append(b)")
            text=replace(text,"same = next((b for b in own if datetime.fromtimestamp(b['t'], MSK).time() == slot), None)",
                         "same = (next((b for b in own if datetime.fromtimestamp(b['t'], MSK).time() == slot), None) if _prepared is None else _prepared['slots'][day].get(slot))")
            text=replace(text,'entry_features=entry_filters.features(bars, atr))',"entry_features=entry_filters.features(bars, atr, _widths=None if _prepared is None else _prepared['widths']))")
        (target/name).write_text(text,encoding='utf-8',newline='\n')
    commit=subprocess.check_output(['git','-C',str(args.source),'rev-parse','HEAD'],text=True).strip()
    (target/'manifest.json').write_text(json.dumps(dict(repository='terminal-3',commit=commit,source_sha256=hashes,
        adaptations=['Chart timeframe whitelist 1m–1D','Causal prepared RSI/ATR/session/width inputs; formulas unchanged']),indent=2)+'\n',encoding='utf-8')


if __name__=='__main__':main()

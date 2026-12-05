"""JSON bridge to the user's numerical model. No broker, database or network API."""
import contextlib
import csv
import io
import json
from pathlib import Path
import sys
import tempfile
from datetime import datetime, timezone, timedelta

sys.path.insert(0, str(Path(__file__).parent / 'vendor'))


def calculate(data):
    from main import run_pipeline
    bars = data['bars']
    seconds, horizon = data['seconds'], data['horizon']
    with tempfile.TemporaryDirectory(prefix='fomo-math-') as directory:
        file = Path(directory) / 'CHART.csv'
        with file.open('w', newline='', encoding='utf-8') as handle:
            writer = csv.writer(handle)
            writer.writerow(['time', 'open', 'high', 'low', 'close', 'volume'])
            zone = timezone(timedelta(hours=3)) if data.get('source') == 'moex' else timezone.utc
            for b in bars:
                writer.writerow([datetime.fromtimestamp(b['t'] / 1000, zone).isoformat(),
                                 b['o'], b['h'], b['l'], b['c'], b['v']])
        # The original model prints progress. Keep stdout exclusively JSON.
        with contextlib.redirect_stdout(io.StringIO()):
            result = run_pipeline(str(file), forecast_horizon=horizon, tf_seconds_override=seconds)
    forecast = result['forecast']
    return dict(modelVersion=result['model_version'],
                points=[dict(step=i, median=float(m), low=float(lo), high=float(hi))
                        for i, (m, lo, hi) in enumerate(zip(forecast['median_path'], forecast['P10'], forecast['P90']))],
                probabilities=forecast['probabilities'], direction=forecast['direction'],
                trajectoryCount=forecast['trajectory_count'], observations=result['n_bars'],
                probabilityKind=forecast['probability_kind'], warnings=result['warnings'],
                elapsedSeconds=result['elapsed_sec'])


if __name__ == '__main__':
    try:
        result = calculate(json.load(sys.stdin))
        print(json.dumps(result, allow_nan=False, separators=(',', ':')))
    except Exception:
        # Do not leak source paths, raw prices or environment into the browser.
        print(json.dumps({'error': 'Model calculation failed. Check history and Python dependencies.'}))
        sys.exit(1)

"""Unknown event age is not age zero; indicator warmup is not market data."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
import numpy as np
import pandas as pd

from data_prep import load_csv
from features import compute_features
from utils import calc_atr

EVENT_AGES=('barssincebulldivreg','barssincebeardivreg','barssincebulldivhid','barssincebeardivhid')


def event_aware_features(raw,*,age_cap=200):
    if isinstance(age_cap,bool) or not isinstance(age_cap,int) or age_cap<=10:
        raise ValueError('Finite event age cap must exceed the recent-event window')
    frame=raw.copy(deep=True)
    if 'event_age_cap' in raw.attrs:
        if raw.attrs['event_age_cap'] != age_cap:
            raise ValueError('Already encoded event ages cannot be recapped')
        return frame
    # Compare actual ages before capping: two old events may still have a
    # meaningful order, even when both encoded ages equal the cap.
    ages = {name: raw[name].to_numpy(float) for name in EVENT_AGES}
    for name in EVENT_AGES:
        age=ages[name]
        known=np.isfinite(age)
        if (age[known]<0).any():
            raise ValueError('Negative event age is invalid')
        frame[name]=np.where(known,np.minimum(age,age_cap),float(age_cap))
        frame[name+'_observed']=known.astype(float)
    for suffix,bull,bear in [('reg',EVENT_AGES[0],EVENT_AGES[1]),('hid',EVENT_AGES[2],EVENT_AGES[3])]:
        b=frame[bull+'_observed'].to_numpy(bool)
        s=frame[bear+'_observed'].to_numpy(bool)
        with np.errstate(invalid='ignore'):
            difference=np.sign(ages[bear]-ages[bull])
        frame['divbias'+suffix]=np.where(b&s,difference,np.where(b,1.,np.where(s,-1.,0.)))
    frame['divbiascombined']=frame.divbiasreg+frame.divbiashid
    for direction,names in [('bull',(EVENT_AGES[0],EVENT_AGES[2])),('bear',(EVENT_AGES[1],EVENT_AGES[3]))]:
        recent=np.zeros(len(frame),bool)
        for name in names:
            recent |= frame[name+'_observed'].to_numpy(bool)&(frame[name].to_numpy(float)<=10)
        frame['hasrecentdiv'+direction]=recent.astype(float)
    frame.attrs.update(raw.attrs)
    frame.attrs['event_age_cap']=age_cap
    frame.attrs['event_age_contract']=f'capped at {age_cap} bars, explicit observed flag, unknown is never age zero'
    return frame


def contiguous_available_suffix(raw,*,minimum_rows=50):
    """No joining nonadjacent candles across missing-indicator observations."""
    frame=event_aware_features(raw)
    finite=np.isfinite(frame.to_numpy(float)).all(axis=1)
    unavailable=np.flatnonzero(~finite)
    start=int(unavailable[-1]+1) if len(unavailable) else 0
    suffix=frame.iloc[start:].copy()
    return suffix,dict(available=len(suffix)>=minimum_rows,source_rows=len(raw),
                       contiguous_available_rows=len(suffix),start_position=start,
                       unavailable_rows=int((~finite).sum()),minimum_rows=minimum_rows,
                       meaning='no zero imputation and no transition across removed gaps')


def audit(path,*,last_rows=1000):
    frame=load_csv(str(path)).iloc[-last_rows:].reset_index(drop=True)
    raw=compute_features(frame,calc_atr(frame.high.to_numpy(),frame.low.to_numpy(),frame.close.to_numpy()))
    encoded=event_aware_features(raw)
    suffix,status=contiguous_available_suffix(raw)
    report=dict(source=str(path),as_of=str(frame.time.iloc[-1]),**status,
                core_features=len(raw.columns),encoded_features=len(encoded.columns),event_ages={})
    for name in EVENT_AGES:
        values=raw[name].to_numpy(float)
        report['event_ages'][name]=dict(unobserved=int((~np.isfinite(values)).sum()),
                                       actual_zero_age_events=int(np.count_nonzero(values==0)),
                                       fake_zero_ages_under_old_imputation=int((~np.isfinite(values)).sum()))
    report['bias_rows_corrected']=int((raw.divbiascombined.to_numpy()!=encoded.divbiascombined.to_numpy()).sum())
    return report


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--csv',nargs='+',required=True)
    parser.add_argument('--output',required=True)
    args=parser.parse_args()
    records=[audit(p) for p in args.csv]
    Path(args.output).write_text(json.dumps(records,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf-8')
    for row in records:
        print(row['source'],'usable contiguous rows',row['contiguous_available_rows'],
              'fake event ages',sum(e['fake_zero_ages_under_old_imputation'] for e in row['event_ages'].values()))


if __name__=='__main__':
    main()

"""Causal indicators calculated exclusively from OHLCV candles.

Real trade delta/CVD cannot be recovered from OHLCV. Volume pressure is
explicitly an OHLCV proxy and is never represented as exchange CVD.
"""
import numpy as np
import pandas as pd

from utils import (calc_alma, calc_atr, calc_rsi, calc_macd, calc_stochastic,
                   calc_mfi, calc_cmf, calc_ad, calc_elder_force)


def compute_indicators(candles: pd.DataFrame) -> pd.DataFrame:
    columns = ['time', 'open', 'high', 'low', 'close', 'volume']
    frame = candles.loc[:, columns].copy()
    o, h, l, c, v = (frame[key].to_numpy(dtype=float)
                      for key in ['open', 'high', 'low', 'close', 'volume'])
    for period in (20, 50, 200):
        frame[f'ALMA {period}'] = calc_alma(c, period)
    frame['ATR'] = calc_atr(h, l, c, 14)
    frame['RSI'] = calc_rsi(c, 14)
    frame['MACD'], frame['Signal line'], frame['Histogram'] = calc_macd(c)
    frame['%K'], frame['%D'] = calc_stochastic(h, l, c)
    frame['MF'] = calc_mfi(h, l, c, v, 14)
    frame['CMF'] = calc_cmf(h, l, c, v, 14)
    frame['Accumulation/Distribution'] = calc_ad(h, l, c, v)
    frame['Elder Force Index'] = calc_elder_force(c, v, 13)
    frame['Volume MA'] = pd.Series(v, index=frame.index).rolling(20).mean()
    frame['Basis'] = pd.Series(c, index=frame.index).rolling(20).mean()
    std = pd.Series(c, index=frame.index).rolling(20).std(ddof=0)
    frame['Upper'], frame['Lower'] = frame['Basis'] + 2 * std, frame['Basis'] - 2 * std
    # Session VWAP and volume-weighted dispersion; only elapsed session bars.
    session = pd.to_datetime(frame['time']).dt.normalize()
    tp = (h + l + c) / 3.0
    means,dispersion=np.full(len(frame),np.nan),np.full(len(frame),np.nan)
    weight,mean,m2,last=0.,0.,0.,None
    # Weighted central-moment update: subtracting E[P]^2 from E[P^2]
    # created artificial VWAP bands on perfectly flat sessions.
    for i,(day,price,volume) in enumerate(zip(session,tp,v)):
        if day!=last:
            weight,mean,m2,last=0.,0.,0.,day
        if volume>0:
            if weight==0:
                weight,mean,m2=volume,price,0.
            else:
                updated_weight=weight+volume
                delta=price-mean
                updated_mean=mean+volume/updated_weight*delta
                m2+=volume*delta*(price-updated_mean)
                weight,mean=updated_weight,updated_mean
        if weight>0:
            means[i],dispersion[i]=mean,np.sqrt(max(m2/weight,0.))
    frame['VWAP'] = means
    frame['Upper Band #1'], frame['Lower Band #1'] = means+dispersion, means-dispersion
    frame.attrs['input_contract'] = 'OHLCV only; uploaded indicator columns ignored'
    frame.attrs['cvd_source'] = 'unavailable_from_ohlcv'
    return frame

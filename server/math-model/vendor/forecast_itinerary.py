"""Restore an ordered price route, separately from the target ladder.

The central forecast supplies the order (including corrections); known strong
levels annotate crossings. Joint route probabilities count actual weighted
simulated paths following that order, never products of diagnostic scores.
No minimum-confidence filter suppresses the displayed route.
"""
from __future__ import annotations
import numpy as np
from distributions import normalized_weights, weighted_quantile


def turning_indices(path, threshold):
    """Directional-change compression for a FORECAST curve, not past pivots."""
    values=np.asarray(path,float)
    if len(values)<2:
        return [0]
    points=[0]
    trend=0
    top=bottom=0
    for i in range(1,len(values)):
        if trend==0:
            if values[i]>values[top]: top=i
            if values[i]<values[bottom]: bottom=i
            if values[i]-values[bottom]>=threshold and i!=bottom:
                if bottom and values[0]-values[bottom]>=threshold: points.append(bottom)
                trend=1;top=i
            elif values[top]-values[i]>=threshold and i!=top:
                if top and values[top]-values[0]>=threshold: points.append(top)
                trend=-1;bottom=i
        elif trend>0:
            if values[i]>=values[top]: top=i
            elif values[top]-values[i]>=threshold:
                points.append(top);trend=-1;bottom=i
        else:
            if values[i]<=values[bottom]: bottom=i
            elif values[i]-values[bottom]>=threshold:
                points.append(bottom);trend=1;top=i
    if points[-1]!=len(values)-1:
        points.append(len(values)-1)
    return points


def ordered_probabilities(paths, nodes, weights):
    """Joint first passages through the entire prefix, on simulated closes.

Same-bar crossings are allowed for successive targets in the same direction.
After a reversal a strictly later close is necessary: OHLC order is not
invented. Timing is conditional on paths completing that route prefix.
"""
    n,width=paths.shape
    cursor=np.zeros(n,int)
    previous_price=float(paths[0,0])
    previous_direction=0
    previous_probability=1.
    clock=np.arange(width)[None,:]
    for node in nodes:
        price=node['price']
        direction=int(np.sign(price-previous_price))
        if direction==0:
            node.update(p_sequence=None,p_step_given_previous=None,sequence_touch_bars=None,
                        probability_kind='stationary point, not a directed first-passage event')
            continue
        earliest=cursor+(1 if not previous_direction or direction!=previous_direction else 0)
        crossing=(direction*(paths-price)>=0)&(clock>=earliest[:,None])
        hit=crossing.any(axis=1)
        cursor=np.where(hit,crossing.argmax(axis=1),width)
        probability=float(weights[hit].sum())
        timing=None
        if probability>0:
            timing=dict(zip(('p10','median','p90'),weighted_quantile(cursor[hit],[.1,.5,.9],weights[hit]).tolist()))
        node.update(p_sequence=probability,
            p_step_given_previous=min(1.,probability/previous_probability) if previous_probability>0 else None,
            sequence_touch_bars=timing,
            probability_kind='weighted model probability of ordered closes within forecast horizon; not calibrated accuracy')
        previous_direction,previous_price,previous_probability=direction,price,probability


def build_itinerary(paths, levels, S0, tf_hours, atr_last, *, path_weights=None, median_path=None, direction='FLAT'):
    paths=np.asarray(paths,float)
    if (paths.ndim!=2 or not len(paths) or paths.shape[1]<2 or not np.isfinite(paths).all()
            or (paths<=0).any() or not np.isfinite([S0,tf_hours,atr_last]).all()
            or S0<=0 or tf_hours<=0 or atr_last<0
            or not np.allclose(paths[:,0],S0,rtol=1e-12,atol=0)):
        raise ValueError('Positive, aligned actual predictive paths and known origin required')
    weights=normalized_weights(len(paths),path_weights)
    median=np.asarray(median_path,float) if median_path is not None else np.asarray([
        weighted_quantile(paths[:,i],[.5],weights)[0] for i in range(paths.shape[1])])
    if (median.shape!=(paths.shape[1],) or not np.isfinite(median).all() or (median<=0).any()
            or not np.isclose(median[0],S0,rtol=1e-12,atol=0)
            or (median<paths.min(axis=0)-1e-10*S0).any() or (median>paths.max(axis=0)+1e-10*S0).any()):
        raise ValueError('Central route curve must belong to the predictive distribution')
    tolerance=64*np.finfo(float).eps*S0
    threshold=max(.5*atr_last,tolerance)
    turns=turning_indices(median,threshold)
    strong={}
    for level in levels:
        if not level.get('is_strong'):
            continue
        price=float(level['price'])
        if not np.isfinite(price) or price<=0:
            raise ValueError('Invalid known strong level')
        if price not in strong or level.get('power',0)>strong[price].get('power',0):
            strong[price]=level
    nodes=[]
    for left,right in zip(turns,turns[1:]):
        a,b=float(median[left]),float(median[right])
        sign=int(np.sign(b-a))
        crossed=sorted((p for p in strong if sign*(p-a)>tolerance and sign*(b-p)>=-tolerance),reverse=sign<0) if sign else []
        segment=[]
        for price in crossed:
            hits=np.flatnonzero(sign*(median[left+1:right+1]-price)>=-tolerance)
            if len(hits):
                segment.append((left+1+int(hits[0]),price,strong[price],'level'))
        segment.append((right,b,None,'endpoint' if right==len(median)-1 else 'turn'))
        for bar,price,level,kind in segment:
            if nodes and abs(nodes[-1]['price']-price)<=tolerance:
                if kind=='endpoint': nodes[-1]['ends_horizon']=True
                continue
            previous=nodes[-1] if nodes else dict(price=float(S0),forecast_bar=0)
            change=100*(price/previous['price']-1)
            bars=bar-previous['forecast_bar']
            side=int(np.sign(change))
            phase='flat' if not side else ('correction' if direction in ('UP','DOWN') and side!=(1 if direction=='UP' else -1) else 'advance')
            nodes.append(dict(step=len(nodes)+1,price=price,kind=kind,phase=phase,
                arrow='🟢▲' if side>0 else ('🔴▼' if side<0 else '⚪━'),
                name=level.get('name','') if level else '',source_tf=level.get('source_tf') if level else None,
                level_power=level.get('power') if level else None,forecast_bar=int(bar),
                forecast_hours=float(bar*tf_hours),step_bars=int(bars),distance_pct=float(change),
                speed_pct_per_bar=float(change/bars) if bars>0 else None,
                speed_pct_per_nominal_hour=float(change/(bars*tf_hours)) if bars>0 else None,
                ends_horizon=kind=='endpoint'))
    ordered_probabilities(paths,nodes,weights)
    return dict(kind='ordered_central_price_route',direction=direction,origin_price=float(S0),
        primary_route=nodes,central_curve=median.tolist(),forecast_horizon=paths.shape[1]-1,
        geometry_compression=dict(basis='directional changes of forecast median',threshold_price=threshold),
        probability_calibrated=False,confidence_filter_applied=False,
        timing_basis='forecast bars and nominal TF hours; not an exchange trading-calendar prediction',
        caveat='Central scenario, not a guaranteed realised path. Sequence probabilities refer to simulated closes in the stated horizon, not observed 41/44 target accuracy.')

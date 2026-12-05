"""
Математическая модель v2.6.3 — Блок 4: Хаос OGY+UPO.

Embedding, Lyapunov (Rosenstein), Correlation Dimension,
LZW complexity, UPO detection, OGY forecast.
"""
import numpy as np

from config import (
    CHAOS_EMBEDDING_DIM, CHAOS_TAU, CHAOS_ADAPTIVE_EMBEDDING,
    CHAOS_UPO_PERIODS,
    CHAOS_UPO_THRESHOLD_PERCENTILE, CHAOS_UPO_MIN_FREQUENCY,
    CHAOS_UPO_MIN_PREDICTABILITY, CHAOS_LZW_SHUFFLES,
    CHAOS_GP_REF_POINTS,
)


def _compute_ami_tau(returns: np.ndarray, max_lag: int = 50) -> int:
    """Адаптивный τ через первый минимум автовзаимной информации (AMI).

    Stub: реализация O(N × max_lag). Возвращает default при неудаче.
    """
    n = len(returns)
    if n < max_lag * 2:
        return CHAOS_TAU

    # Бинаризация для быстрой MI оценки
    med = np.median(returns)
    binary = (returns > med).astype(int)

    prev_mi = float("inf")
    for lag in range(1, max_lag + 1):
        # Простая оценка MI через совместные/маргинальные частоты
        x = binary[:n - lag]
        y = binary[lag:]
        p00 = np.mean((x == 0) & (y == 0))
        p01 = np.mean((x == 0) & (y == 1))
        p10 = np.mean((x == 1) & (y == 0))
        p11 = np.mean((x == 1) & (y == 1))
        px0 = np.mean(x == 0)
        px1 = 1 - px0
        py0 = np.mean(y == 0)
        py1 = 1 - py0

        mi = 0.0
        for pxy, px, py in [(p00, px0, py0), (p01, px0, py1),
                             (p10, px1, py0), (p11, px1, py1)]:
            if pxy > 1e-10 and px > 1e-10 and py > 1e-10:
                mi += pxy * np.log(pxy / (px * py))

        if mi > prev_mi:  # первый минимум
            return lag - 1 if lag > 1 else 1
        prev_mi = mi

    return CHAOS_TAU  # fallback


def _compute_fnn_m(returns: np.ndarray, tau: int,
                   threshold: float = 0.01, m_max: int = 15) -> int:
    """Адаптивный m через ложные ближайшие соседи (FNN).

    Stub: O(N² × m_max). Возвращает default при неудаче или timeout.
    """
    import time
    t_start = time.time()

    for m in range(2, m_max + 1):
        if time.time() - t_start > 5.0:  # таймаут 5 сек
            return CHAOS_EMBEDDING_DIM

        X = time_delay_embedding(returns, m, tau)
        X_next = time_delay_embedding(returns, m + 1, tau)

        n = min(len(X), len(X_next))
        if n < 20:
            return m

        # Доля FNN
        fnn_count = 0
        sample_size = min(200, n)
        rng = np.random.RandomState(42)
        indices = rng.choice(n, size=sample_size, replace=False)

        for i in indices:
            dists = np.sqrt(np.sum((X[:n] - X[i]) ** 2, axis=1))
            dists[max(0, i - 1):min(n, i + 2)] = float("inf")
            j = np.argmin(dists)
            d_m = dists[j]
            if d_m < 1e-15:
                continue

            d_m1 = np.sqrt(np.sum((X_next[i] - X_next[j]) ** 2))
            if (d_m1 / d_m - 1) > 10:  # порог FNN
                fnn_count += 1

        fnn_ratio = fnn_count / sample_size
        if fnn_ratio < threshold:
            return m

    return CHAOS_EMBEDDING_DIM  # fallback


def time_delay_embedding(returns: np.ndarray, m: int = CHAOS_EMBEDDING_DIM,
                         tau: int = CHAOS_TAU) -> np.ndarray:
    """Row i ends at returns[i + (m-1)*tau]; col 0 is the latest return."""
    offset = (m - 1) * tau
    count = len(returns) - offset
    if count <= 0:
        return np.empty((0, m))
    return np.column_stack([returns[offset - j*tau:offset - j*tau + count]
                            for j in range(m)])


def lyapunov_rosenstein(X: np.ndarray, dt: float = 1.0) -> dict:
    """Максимальный показатель Ляпунова методом Розенштейна."""
    n = len(X)
    if n < 20:
        return {"lambda1": 0.0, "T_lyap": float("inf")}

    N_lyap = min(n, max(20, n // 10))

    # Найти ближайшего соседа для каждой точки (исключая temporal neighbors)
    min_sep = max(1, (X.shape[1] if X.ndim > 1 else 1))
    divergence = []

    for i in range(N_lyap):
        # Расстояния
        if X.ndim == 1:
            dists = np.abs(X - X[i])
        else:
            dists = np.sqrt(np.sum((X - X[i]) ** 2, axis=1))
        dists[max(0, i - min_sep):min(n, i + min_sep + 1)] = float("inf")

        j = np.argmin(dists)
        d0 = dists[j]
        if d0 < 1e-15:
            continue

        # Отслеживание расхождения
        max_k = min(n - i, n - j, 50)
        for k in range(1, max_k):
            if X.ndim == 1:
                dk = abs(X[i + k] - X[j + k])
            else:
                dk = np.sqrt(np.sum((X[i + k] - X[j + k]) ** 2))
            if dk > 0:
                while len(divergence) <= k:
                    divergence.append([])
                divergence[k].append(np.log(dk / d0))

    if len(divergence) < 3:
        return {"lambda1": 0.0, "T_lyap": float("inf")}

    # Среднее divergence
    mean_div = []
    for k in range(1, len(divergence)):
        if divergence[k]:
            mean_div.append((k * dt, np.mean(divergence[k])))

    if len(mean_div) < 3:
        return {"lambda1": 0.0, "T_lyap": float("inf")}

    # Линейная регрессия: slope = λ₁
    t_vals = np.array([v[0] for v in mean_div])
    y_vals = np.array([v[1] for v in mean_div])

    # Берём первую треть для линейного участка
    n_fit = max(3, len(t_vals) // 3)
    coeffs = np.polyfit(t_vals[:n_fit], y_vals[:n_fit], 1)
    lambda1 = float(coeffs[0])

    T_lyap = 1.0 / lambda1 if lambda1 > 0 else float("inf")

    return {"lambda1": lambda1, "T_lyap": T_lyap}


def correlation_dimension(X: np.ndarray, n_ref: int = CHAOS_GP_REF_POINTS) -> float:
    """Корреляционная размерность D2 (Grassberger-Procaccia)."""
    n = len(X)
    if n < 50:
        return 0.0

    # Случайно выбираем reference points
    rng = np.random.RandomState(42)
    ref_idx = rng.choice(n, size=min(n_ref, n), replace=False)

    # Вычисляем попарные расстояния
    dists = []
    for i in ref_idx:
        if X.ndim == 1:
            d = np.abs(X - X[i])
        else:
            d = np.sqrt(np.sum((X - X[i]) ** 2, axis=1))
        d[i] = float("inf")
        dists.extend(d[d < float("inf")])

    dists = np.array(dists)
    dists = dists[dists > 0]

    if len(dists) < 100:
        return 0.0

    # C(r) = fraction of pairs with dist < r
    log_r = np.linspace(np.log(np.percentile(dists, 5)),
                        np.log(np.percentile(dists, 95)), 30)
    log_C = []
    for lr in log_r:
        r = np.exp(lr)
        count = np.sum(dists < r) / len(dists)
        if count > 0:
            log_C.append(np.log(count))
        else:
            log_C.append(-20)

    log_C = np.array(log_C)

    # Линейная регрессия на центральной части
    n_pts = len(log_r)
    start = n_pts // 4
    end = 3 * n_pts // 4
    if end - start < 3:
        return 0.0

    coeffs = np.polyfit(log_r[start:end], log_C[start:end], 1)
    D2 = float(coeffs[0])

    return max(0.0, D2)


def lzw_complexity(data: np.ndarray) -> float:
    """LZW complexity. Квантование 4 символами U/u/d/D по ±0.5σ (ТЗ v3.0 §4.4).

    U = сильный рост (> +0.5σ), u = слабый рост (0..+0.5σ),
    d = слабое падение (−0.5σ..0), D = сильное падение (< −0.5σ).
    """
    sigma = float(np.std(data))
    if sigma < 1e-12:
        symbols = "u" * len(data)
    else:
        thr = 0.5 * sigma
        symbols = "".join(
            "U" if x > thr else ("D" if x < -thr else ("u" if x >= 0 else "d"))
            for x in data
        )

    # LZW counting (4-символьный алфавит)
    dictionary = set()
    w = ""
    complexity = 0
    for c in symbols:
        wc = w + c
        if wc in dictionary:
            w = wc
        else:
            dictionary.add(wc)
            complexity += 1
            w = c

    return complexity


def compute_predictability(returns: np.ndarray) -> float:
    """predictability = 1 - lzw_complexity / median(random, 20 shuffles)."""
    actual = lzw_complexity(returns)

    rng = np.random.RandomState(42)
    random_complexities = []
    for _ in range(CHAOS_LZW_SHUFFLES):
        shuffled = rng.permutation(returns)
        random_complexities.append(lzw_complexity(shuffled))

    median_random = np.median(random_complexities)
    if median_random == 0:
        return 0.0

    return float(np.clip(1.0 - actual / median_random, 0.0, 1.0))


def detect_upo(X: np.ndarray, returns: np.ndarray) -> list[dict]:
    """Детекция нестабильных периодических орбит (UPO)."""
    n = len(X)
    if n < 50:
        return []

    # Порог: P5 попарных расстояний
    rng = np.random.RandomState(42)
    sample_idx = rng.choice(n, size=min(200, n), replace=False)
    sample_dists = []
    for i in range(len(sample_idx)):
        for j in range(i + 1, min(i + 10, len(sample_idx))):
            if X.ndim == 1:
                d = abs(X[sample_idx[i]] - X[sample_idx[j]])
            else:
                d = np.sqrt(np.sum((X[sample_idx[i]] - X[sample_idx[j]]) ** 2))
            sample_dists.append(d)

    if not sample_dists:
        return []

    threshold = np.percentile(sample_dists, CHAOS_UPO_THRESHOLD_PERCENTILE)
    predictability = compute_predictability(returns)

    orbits = []
    for period in CHAOS_UPO_PERIODS:
        if n < period * 3:
            continue

        count = 0
        for i in range(n - period):
            if X.ndim == 1:
                d = abs(X[i] - X[i + period])
            else:
                d = np.sqrt(np.sum((X[i] - X[i + period]) ** 2))
            if d < threshold:
                count += 1

        frequency = count / (n - period)

        if frequency > CHAOS_UPO_MIN_FREQUENCY and predictability > CHAOS_UPO_MIN_PREDICTABILITY:
            # Stat test: сравнение с shuffles
            rng2 = np.random.RandomState(42 + period)
            shuffle_freqs = []
            for _ in range(CHAOS_LZW_SHUFFLES):
                perm = rng2.permutation(X)
                cnt = 0
                for i in range(len(perm) - period):
                    if X.ndim == 1:
                        d = abs(perm[i] - perm[i + period])
                    else:
                        d = np.sqrt(np.sum((perm[i] - perm[i + period]) ** 2))
                    if d < threshold:
                        cnt += 1
                shuffle_freqs.append(cnt / (len(perm) - period))

            if frequency > np.median(shuffle_freqs):
                orbits.append({
                    "period": period,
                    "frequency": float(frequency),
                    "significant": True,
                })

    return orbits


def ogy_forecast(X, returns, orbits, close, horizon):
    """Past-only phase analogs, aligned to endpoints and rebased to today's S0.

    Returns are never compressed by removing zeros. Each analogue continuation
    is expressed as relative log returns, not copied absolute historical prices.
    """
    from distributions import weighted_quantile, normalized_weights
    returns, close = np.asarray(returns), np.asarray(close)
    X = np.asarray(X)
    offset = len(returns) - len(X)
    if len(returns) != len(close) or offset < 0 or horizon < 1:
        raise ValueError("Phase vectors and candle returns must be aligned")
    endpoints = offset + np.arange(len(X))
    latest = len(returns) - 1
    eligible = np.flatnonzero((endpoints + horizon <= latest)
                              & (endpoints <= latest - max(offset + 1, horizon)))
    if len(eligible) < 3:
        return {"on_orbit": False, "forecast": None, "paths": [], "n_analogs": 0}
    distances = np.linalg.norm(X[eligible] - X[-1], axis=1)
    take = np.argsort(distances)[:10]
    indices = eligible[take]
    weight = normalized_weights(len(take), 1 / np.maximum(distances[take], 1e-8))
    paths = []
    for index in indices:
        anchor = int(endpoints[index])
        future_returns = returns[anchor + 1:anchor + 1 + horizon]
        paths.append(np.r_[close[-1], close[-1] * np.exp(np.cumsum(future_returns))])
    paths = np.asarray(paths)
    median = [float(weighted_quantile(paths[:, t], [.5], weight)[0])
              for t in range(1, horizon + 1)]
    on_orbit = any(latest >= int(orbit["period"])
                   and np.linalg.norm(X[-1] - X[-int(orbit["period"]) - 1])
                   < max(float(np.std(X[:, 0])) * .5, 1e-10)
                   for orbit in orbits if len(X) > int(orbit["period"]))
    return {"on_orbit": on_orbit, "forecast": median, "paths": paths.tolist(),
            "weights": weight.tolist(), "n_analogs": len(paths),
            "neighbor_end_indices": endpoints[indices].tolist(),
            "origin": float(close[-1]), "index_offset": offset,
            "kind": "relative historical analog distribution; not a chaos certainty"}


def run_chaos_analysis(returns: np.ndarray, close: np.ndarray,
                       horizon: int) -> dict:
    """Полный хаос-анализ."""
    # Фильтрация нулей
    clean_returns = np.asarray(returns, dtype=float).copy()
    if len(clean_returns) != len(close):
        raise ValueError("Return/candle alignment lost")
    if len(clean_returns) < 50:
        return {
            "lambda1": 0.0, "T_lyap": float("inf"),
            "D2": 0.0, "predictability": 0.0,
            "orbits": [], "forecast": {"on_orbit": False, "forecast": None},
        }

    # Embedding (опционально адаптивные m, τ)
    m = CHAOS_EMBEDDING_DIM
    tau = CHAOS_TAU
    if CHAOS_ADAPTIVE_EMBEDDING:
        tau = _compute_ami_tau(clean_returns)
        m = _compute_fnn_m(clean_returns, tau)

    X = time_delay_embedding(clean_returns, m, tau)
    if len(X) < 20:
        return {
            "lambda1": 0.0, "T_lyap": float("inf"),
            "D2": 0.0, "predictability": 0.0,
            "orbits": [], "forecast": {"on_orbit": False, "forecast": None},
        }

    # Lyapunov
    lyap = lyapunov_rosenstein(X)

    # Correlation dimension
    D2 = correlation_dimension(X)

    # Predictability
    predictability = compute_predictability(clean_returns)

    # UPO
    orbits = detect_upo(X, clean_returns)

    # OGY forecast
    forecast = ogy_forecast(X, clean_returns, orbits, close, horizon)

    # T_lyap_bars: максимальный горизонт надёжного прогноза (в барах)
    lambda1 = lyap["lambda1"]
    if lambda1 > 1e-10:
        T_lyap_bars = int(1.0 / lambda1)
    else:
        T_lyap_bars = horizon  # без ограничения

    return {
        "lambda1": lambda1,
        "T_lyap": lyap["T_lyap"],
        "T_lyap_bars": T_lyap_bars,
        "D2": D2,
        "predictability": predictability,
        "orbits": orbits,
        "forecast": forecast,
    }


def compute_chaos_validation(chaos_result: dict, hmm_direction: str,
                              S0: float) -> dict:
    """v3.1: вердикт хаоса — confirmed / warning / no_data.

    Спека v3.1 §Принципы: хаос отвечает на вопрос «можно ли верить».

    Правила:
      - confirmed: predictability > 0.6 И forecast.direction == hmm.direction
      - warning:   direction-конфликт ИЛИ predictability < 0.3
      - no_data:   иначе (predictability 0.3..0.6 без чёткой ориентации)

    Args:
        chaos_result: выход run_chaos_analysis()
        hmm_direction: "BULL" / "BEAR" / "NEUTRAL" из HMM
        S0: текущая цена (для определения направления forecast)

    Returns:
        {validation, reason, predictability, direction_match}
    """
    predictability = float(chaos_result.get("predictability", 0))
    forecast = chaos_result.get("forecast", {})
    forecast_values = forecast.get("forecast") if forecast else None

    # Определяем направление forecast (если есть)
    forecast_direction = None
    if forecast_values and len(forecast_values) > 0:
        final = float(forecast_values[-1])
        if final > S0 * 1.003:
            forecast_direction = "BULL"
        elif final < S0 * 0.997:
            forecast_direction = "BEAR"
        else:
            forecast_direction = "NEUTRAL"

    # Нормализация HMM-направления
    hmm_dir = (hmm_direction or "").upper()
    if hmm_dir in ("БОКОВОЙ", "FLAT"):
        hmm_dir = "NEUTRAL"

    direction_match = (forecast_direction == hmm_dir) if forecast_direction else None

    # Валидация
    if predictability >= 0.6 and direction_match is True:
        return {
            "validation": "confirmed",
            "emoji": "✅",
            "reason": (f"predictability {predictability*100:.0f}% ≥ 60% "
                       f"и направления HMM и Chaos совпадают ({hmm_dir})"),
            "predictability": predictability,
            "direction_match": True,
            "forecast_direction": forecast_direction,
        }
    if direction_match is False:
        return {
            "validation": "warning",
            "emoji": "⚠️",
            "reason": (f"конфликт направлений: HMM={hmm_dir}, "
                       f"Chaos={forecast_direction} "
                       f"(predictability {predictability*100:.0f}%)"),
            "predictability": predictability,
            "direction_match": False,
            "forecast_direction": forecast_direction,
        }
    if predictability < 0.3:
        return {
            "validation": "warning",
            "emoji": "⚠️",
            "reason": (f"predictability {predictability*100:.0f}% < 30% — "
                       f"рынок случаен, paтterns ненадёжны"),
            "predictability": predictability,
            "direction_match": direction_match,
            "forecast_direction": forecast_direction,
        }
    return {
        "validation": "no_data",
        "emoji": "ℹ️",
        "reason": (f"predictability {predictability*100:.0f}% в зоне 30-60% — "
                   f"данных недостаточно для подтверждения"),
        "predictability": predictability,
        "direction_match": direction_match,
        "forecast_direction": forecast_direction,
    }

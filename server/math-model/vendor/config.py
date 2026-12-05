"""
Математическая модель v2.6.3 — конфигурация.
Гиперпараметры из block_7 модели.
"""

# ── MC-GARCH ──
MC_NSIMS = 10_000
MC_SEED = 42
MC_JUMP_SIGMA_MULT = 3.5
MC_JUMP_MIN_THRESHOLD = 0.03
MC_MR_POC_WINDOW = 350          # VP.POC строго 350 баров
MC_CLUSTERS = 3

# ── GARCH(1,1) bounds ──
GARCH_OMEGA_BOUNDS = (1e-8, 1.0)
GARCH_ALPHA_BOUNDS = (0.01, 0.5)
GARCH_BETA_BOUNDS = (0.5, 0.999)

# ── PDE Ремизов ──
PDE_NX = 500
PDE_NT = 200
PDE_N_CHERNOFF = 100
PDE_XRANGE = 0.4  # fallback: ln(S0) ± 0.4
PDE_K_GRID = 4.0  # k × σ_annual × √T (v3.2: 4.0 для покрытия crypto/высоковол активов)
# Спека v3.0 §3.5: коэффициент отражения от уровней (0..1).
# r=0.3 означает: на 30% плотность задерживается у уровня (a*0.7 локально).
PDE_BOUNDARY_REFLECTION = 0.3
PDE_BOUNDARY_HALFWIDTH = 1  # ± сколько узлов сетки вокруг x_L получают отражение

# ── HMM ──
HMM_N_COMPONENTS = 3
HMM_PCA_COMPONENTS = 5
HMM_N_INIT = 10

# ── Хаос (OGY+UPO) ──
CHAOS_EMBEDDING_DIM = 7
CHAOS_TAU = 3
CHAOS_ADAPTIVE_EMBEDDING = False  # AMI+FNN (2b)
CHAOS_UPO_PERIODS = range(3, 21)
CHAOS_UPO_THRESHOLD_PERCENTILE = 5
CHAOS_UPO_MIN_FREQUENCY = 0.10
CHAOS_UPO_MIN_PREDICTABILITY = 0.6
CHAOS_LZW_SHUFFLES = 20
CHAOS_GP_REF_POINTS = 200

# ── Уровни ──
# По 10 сильнейших R и S на каждом ТФ, без ранжирования по расстоянию.
# Если подтверждённых сильных уровней меньше, слабые/выдуманные не добавляются.
LEVELS_R_COUNT = 10
LEVELS_S_COUNT = 10

# Порог склейки дублей (уровни, отстоящие меньше ε × ATR, считаются одним)
LEVELS_MERGE_ATR_MULT = 0.3   # v3.2: возврат к спеке v3.0 §0.5.4 (было 0.12)
LEVELS_EPSILON_ATR_MULT = 0.15

# Volume Profile
LEVELS_VP_WINDOW = 350
LEVELS_VP_BINS = 100
LEVELS_VP_VAH_VAL_THRESHOLD = 0.7

# Фибоначчи — окно для swing H/L
LEVELS_FIBO_WINDOW = 350

# Swing-точки
LEVELS_SWING_WINDOW = 350    # сколько последних баров сканируем
LEVELS_SWING_WING = 5        # ± баров для локального экстремума

# Веса значимости источников для скоринга (чем больше, тем выше приоритет)
LEVELS_SIG_WEIGHTS = {
    # Weekly pivots
    "W.PP": 1.00,
    "W.R1": 1.00, "W.R2": 0.90, "W.R3": 0.80, "W.R4": 0.60, "W.R5": 0.50,
    "W.S1": 1.00, "W.S2": 0.90, "W.S3": 0.80, "W.S4": 0.60, "W.S5": 0.50,
    # Daily pivots
    "D.PP": 0.90,
    "D.R1": 0.90, "D.R2": 0.80, "D.R3": 0.70, "D.R4": 0.50, "D.R5": 0.40,
    "D.S1": 0.90, "D.S2": 0.80, "D.S3": 0.70, "D.S4": 0.50, "D.S5": 0.40,
    # Volume Profile
    "VP.POC": 1.00, "VP.VAH": 0.85, "VP.VAL": 0.85,
    # Fibonacci
    "Fibo.0.236": 0.55, "Fibo.0.382": 0.75, "Fibo.0.500": 0.80,
    "Fibo.0.618": 0.75, "Fibo.0.786": 0.55,
    # Префиксные (fallback)
    "Swing": 0.45,
    "Fibo":  0.65,
    "ATR":   0.20,   # синтетический фоллбэк
}

# ── Route Engine ──
ROUTE_DELTA_ATR_MULT = 0.5      # Δ = 0.5 × ATR(14)
ROUTE_SNAP_THRESHOLD_MULT = 0.25  # snap = 0.25 × Δ
ROUTE_MAX_STEPS = 30
ROUTE_MAX_VISITS = 3
ROUTE_MIN_P = 0.05

# Per-step ATR timing для шагов маршрута:
#   bars = dist / (k_tempo × ATR_bar × F)
ROUTE_ATR_K_TEMPO = 1.0    # темп: сколько ATR бар рынок покрывает в единицу времени
ROUTE_ATR_F = 1.0          # поправочный множитель волатильности/режима

# ── Outlier filter ──
OUTLIER_LOG_RETURN_THRESHOLD = 0.15

# ── Local Vol ──
LOCAL_VOL_BINS = 20
LOCAL_VOL_MIN_OBS = 10

# ── Regime params ──
N_REGIMES = 3

# ── Байес ──
BAYES_ALPHA = 0.1
BAYES_OGY_BOOST_STRENGTH = 0.3   # ogy_boost = 1 + 0.3 × predictability × direction
BAYES_OGY_BOOST_BOUNDS = (0.7, 1.3)
# v3.2: веса исправлены — раньше HMM=0.35, OGY=0.30 (наибольшие) были у
# движков с проблемами. Теперь MC=0.50 (главный полезный сигнал),
# HMM=0.30 (после v3.2 fix — temporal smoothing, K-adaptive),
# PDE=0.15 (corridor), OGY=0.05 (validation, не предиктор).
BAYES_FALLBACK_WEIGHTS = {
    "MC":  0.50,
    "HMM": 0.30,
    "REM": 0.15,
    "OGY": 0.05,
}
BAYES_WALKFORWARD_START = 500
BAYES_LAPLACE_K = 3

# ── Prior calibration ──
PRIOR_MIN_SHARE = 0.05
PRIOR_CONFIRM_MULT = 1.1
PRIOR_REJECT_MULT = 0.9

# ── Manipulation ──
MANIP_VOL_ANOM_THRESHOLD = 2.0
MANIP_WEIGHTS = {
    "hunt":     0.4,
    "vol_anom": 0.3,
    "spread":   0.2,
    "pressure": 0.1,
}
MANIP_SCORE_THRESHOLD = 0.6
MANIP_FLAT_BOOST = 0.15

# ── Diagnostics ──
DIAG_CONVERGENCE_BLOCKS = 4
DIAG_CONVERGENCE_THRESHOLD = 0.01
DIAG_SKEW_THRESHOLD = 1.5
DIAG_KURT_THRESHOLD = 10
DIAG_JUMP_PARTICIPATION_MIN = 0.01
DIAG_SILHOUETTE_MIN = 0.3

# ── Random state ──
RANDOM_STATE = 42

# Loading budget per native timeframe; independent of the forecast horizon.
HISTORY_MAX_BARS = 5000

# Explicit common forecast horizon, not inferred from changes of modal HMM state.
FORECAST_HORIZON_HOURS = 168
FORECAST_MAX_BARS = 1000
# Main route admits only levels likely to be touched before structural cancellation.
ROUTE_MIN_TOUCH_PROBABILITY = 0.50
FORECAST_EVENT_THRESHOLD = 0.003
MODEL_VERSION = '4.1.3-stable-indicator-classification-ohlcv'

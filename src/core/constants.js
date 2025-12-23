// 贪吃蛇自动寻路版
// 使用模块化结构，保持代码清晰

const CELL_SIZE = 20; // 单元格像素
const COLS = 30; // 横向格子数
const ROWS = 30; // 纵向格子数

// 抗伤舍牌进度系数（小于 1，可按需调整）
const SHIELD_PROGRESS_COEFF = 0.8;

// 梅花速度加成的参数配置，可根据需要调整牌型系数与折扣阈值
const CLUB_SPEED_PARAMS = {
  // raw = 系数 * 牌点数总和
  BOMB_COEFF: 0.15, // 炸弹
  PLANE_COEFF: 0.1, // 飞机
  PAIR_COEFF: 0.03, // 对子
  STRAIGHT_COEFF: 0.05, // 顺子
  // raw 折扣参数
  RAW_TIER1: 5,
  RAW_TIER2: 10,
  RAW_MID_DISCOUNT: 0.5,
  RAW_HIGH_DISCOUNT: 0.4,
};

// 飞机和炸弹伤害倍率配置（宏）
const DAMAGE_MULTIPLIERS = {
  PLANE: 0.7, // 飞机伤害倍率
  BOMB: 0.8,  // 炸弹伤害倍率
};

// 难度配置：蛇每移动一步的间隔（毫秒）
const DIFFICULTY_SPEED = {
  easy: 220,
  normal: 160,
  hard: 110,
};

// ========== 游戏配置参数 ==========

// 蛇的颜色配置（可以添加更多颜色供更多玩家使用）
const SNAKE_COLORS = [
  { body: "#ec4899", head: "#db2777" }, // 粉色 - 主玩家
  { body: "#38bdf8", head: "#0ea5e9" }, // 蓝色 - AI 1
  { body: "#a855f7", head: "#8b5cf6" }, // 紫色 - AI 2
  { body: "#f59e0b", head: "#d97706" }, // 橙色 - AI 3（备用）
  { body: "#ffeea0", head: "#c3fbff" }, // 淀色 - AI 4（备用）
];

// 苹果配置
const APPLE_CONFIG = {
  COUNT_PER_ROUND: 3,        // 每轮产生的苹果数量
  LIFETIME_MS: 5000,         // 苹果倒计时（毫秒）
};

// AI 玩家配置
const AI_CONFIG = {
  COUNT: 3,                  // AI 蛇的数量（不包括主玩家）
  DECK_COUNT: 2,             // AI 共享的牌库数量（几副扑克牌）
};

// 顺子/炸弹技能倒计时配置
const SKILL_TIMING_CONFIG = {
  LOTTERY_COUNTDOWN_SEC: 18,           // 选牌界面倒计时（秒）
  DELAY_AFTER_DAMAGE_MS: 1500,         // 顺子跑圈造成伤害后，打开选牌界面前的延迟（毫秒）
  DELAY_AFTER_DISCARD_MS: 1500,        // 顺子跑圈触发舍牌后，打开选牌界面前的延迟（毫秒）
  DELAY_NO_DAMAGE_MS: 500,             // 顺子跑圈未造成伤害时的短暂停顿（毫秒）
};

// 方向向量
const DIRECTIONS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const SUITS = [
  { symbol: "♠", name: "spade" },
  { symbol: "♥", name: "heart" },
  { symbol: "♣", name: "club" },
  { symbol: "♦", name: "diamond" },
];

const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

const RANK_VALUES = {
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  "10": 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
  "2": 15,
};

function getCardValue(rank) {
  return RANK_VALUES[rank] ?? 0;
}

export {
  CELL_SIZE,
  COLS,
  ROWS,
  SHIELD_PROGRESS_COEFF,
  CLUB_SPEED_PARAMS,
  DAMAGE_MULTIPLIERS,
  DIFFICULTY_SPEED,
  SNAKE_COLORS,
  APPLE_CONFIG,
  AI_CONFIG,
  SKILL_TIMING_CONFIG,
  DIRECTIONS,
  SUITS,
  RANKS,
  RANK_VALUES,
  getCardValue,
};



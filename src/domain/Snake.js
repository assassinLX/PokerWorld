import { DIRECTIONS } from "../core/constants.js";

export class Snake {
  constructor(id, color, isMain = false) {
    this.id = id;
    this.color = color;
    this.isMain = isMain;
    this.segments = [];
    this.direction = DIRECTIONS.right;
    this.alive = true;

    // 基础属性：血量与速度
    this.baseMaxHp = 50;
    this.maxHp = 50;
    this.hp = 50;

    // 速度相关：基础速度、来自牌型的 buff、抽牌惩罚
    this.baseSpeed = 8;
    this.speedBuff = 0;
    this.speedPenalty = 0;
    // rawDrawPenalty 记录所有抽牌产生的原始惩罚，用于后续统一结算
    this.rawDrawPenalty = 0;
    // manualPenalty 预留给之后的手动使用牌带来的额外惩罚
    this.manualPenalty = 0;

    // 最近一次用于展示的速度（由游戏逻辑写入）
    this.displaySpeed = this.baseSpeed;

    // 扑克牌相关
    this.cards = []; // 已抽到的所有牌（用于蛇身展示）
    this.hand = []; // 当前"手牌"
    this.activeBuffName = ""; // 当前生效的速度 buff 名称
    this.activeBuffValue = 0;

    // 运动节奏（毫秒累积，用于根据总速度控制移动频率）
    this.moveTimer = 0;

    // AI 技能使用节奏（仅用于非主玩家），用于控制出牌频率
    this.aiSkillTimer = 0;

    // 欠牌队列：记录需要向其他玩家偿还的“第一张牌”目标（存储施法者的 id）
    this.pendingOwedTo = [];

    // 抗伤舍牌进度条：累积舍牌点数 * 系数，达到总出牌次数时可抽一张牌
    this.shieldProgress = 0;
  }

  initAt(x, y, length = 1) {
    this.segments = [];
    for (let i = 0; i < length; i++) {
      this.segments.unshift({ x: x - i, y });
    }
    this.direction = DIRECTIONS.right;
    this.alive = true;

    // 重置战斗与移动相关属性
    this.baseMaxHp = 50;
    this.maxHp = 50;
    this.hp = 50;
    this.baseSpeed = 8;
    this.speedBuff = 0;
    this.speedPenalty = 0;
    this.rawDrawPenalty = 0;
    this.manualPenalty = 0;
    this.displaySpeed = this.baseSpeed;
    this.cards = [];
    this.hand = [];
    this.activeBuffName = "";
    this.activeBuffValue = 0;
    this.moveTimer = 0;
    this.aiSkillTimer = 0;
    this.pendingOwedTo = [];

    // 抗伤舍牌进度条：累积舍牌点数 * 系数，达到总出牌次数时可抽一张牌
    this.shieldProgress = 0;
  }

  head() {
    return this.segments[0];
  }
}

import {
  AI_CONFIG,
  APPLE_CONFIG,
  CELL_SIZE,
  CLUB_SPEED_PARAMS,
  COLS,
  DAMAGE_MULTIPLIERS,
  DIFFICULTY_SPEED,
  DIRECTIONS,
  RANK_VALUES,
  ROWS,
  SHIELD_PROGRESS_COEFF,
  SKILL_TIMING_CONFIG,
  SNAKE_COLORS,
  getCardValue,
} from "../core/constants.js";
import { AudioManager } from "../audio/AudioManager.js";
import { CardDeck } from "../domain/CardDeck.js";
import { Snake } from "../domain/Snake.js";
import { DerivedStatPipeline } from "../systems/DerivedStatPipeline.js";
import { PlayActionStrategyRegistry } from "../systems/PlayActionStrategyRegistry.js";
import { SnakeRenderer } from "./render/SnakeRenderer.js";
import { SnakeAIEngine } from "./ai/SnakeAIEngine.js";
import { SkillSystem } from "./skills/SkillSystem.js";
import { PlaneSkill } from "./skills/PlaneSkill.js";
import { StraightSkill } from "./skills/StraightSkill.js";






export class SnakeGame {
  constructor(canvas, ui) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.ui = ui;
    this.audio = new AudioManager();
    this.playActionProcessor = new PlayActionStrategyRegistry(this);
    this.derivedStatPipeline = new DerivedStatPipeline(this);

    /**
     * 渲染器：只负责 Canvas 绘制。
     *
     * 保守拆分：为了保证零行为改动，renderer 直接读取 SnakeGame 上的渲染态字段。
     */
    this.renderer = new SnakeRenderer(this.canvas, this.ctx);

    /**
     * AI 决策引擎：只负责“是否出牌/出哪些牌”的选择，不直接改世界。
     *
     * 保守拆分：AI 的权威规则（顺子判定/对子伤害映射/总速度）仍由 SnakeGame 提供。
     */
    this.aiEngine = new SnakeAIEngine();

    /**
     * 技能调度器：统一推进“已触发技能”的状态机。
     *
     * 保守拆分：当前阶段仍回调 SnakeGame 内的原技能方法，后续逐步迁移到独立模块。
     */
    this.skillSystem = new SkillSystem(this);

    /**
     * 飞机技能实现（含炸弹第一阶段）：
     * - 负责技能状态机构造/推进/收尾
     * - 状态仍暂存于 `currentPlaneSkill`，以保证渲染与 UI 读取路径不变
     */
    this.planeSkill = new PlaneSkill(this);

    /**
     * 顺子技能实现（含炸弹第二阶段）：
     * - 负责跑马灯控制、抽牌界面展示与结算
     * - 状态仍暂存于 `currentStraightSkill/isProcessingStraight` 等字段，避免影响主循环暂停逻辑
     */
    this.straightSkill = new StraightSkill(this);






    this.gridWidth = COLS;
    this.gridHeight = ROWS;

    // 分成两副牌：主玩家一副，所有 AI 共享另一副（根据配置可以是多副）
    this.playerDeck = new CardDeck(1); // 主玩家始终使用1副牌
    this.aiDeck = new CardDeck(AI_CONFIG.DECK_COUNT); // AI使用配置的副数

    this.difficulty = "normal";
    // baseInterval 表示在总速度为 5 时，每移动一步的基准时间间隔（毫秒）
    this.baseInterval = DIFFICULTY_SPEED[this.difficulty];

    this.lastTickTime = 0;
    this.running = false;
    this.gameOver = false;

    this.snakes = [];
    this.mainSnake = null;

    // 出牌历史：分别记录主玩家与所有 AI 玩家最近的出牌情况
    this.mainPlayHistory = [];
    this.aiPlayHistory = [];

    // 全局出牌动作队列：记录所有玩家已打出的牌，按时间顺序等待结算
    this.playActionQueue = [];
    this.playActionSeq = 0;

    // 多苹果与范围攻击相关
    this.foods = []; // 当前场上的所有苹果（普通+特殊）
    this.nextFoodId = 1;
    this.appleLifetimeMs = APPLE_CONFIG.LIFETIME_MS; // 使用配置的苹果倒计时
    this.poisonZoneLifetimeMs = 5000; // 对子范围攻击光圈持续时间
    this.poisonZones = []; // 对子范围攻击光圈列表
    this.nextPoisonZoneId = 1;

    // 扣血飘字效果
    this.damageTexts = [];

    // 顺子攻击系统：跑马灯队列
    this.straightSkillQueue = []; // 待执行的顺子技能队列
    this.currentStraightSkill = null; // 当前正在执行的顺子技能
    this.isProcessingStraight = false; // 是否正在处理顺子技能

    // 飞机技能：小鸟抓取 + 选牌展示
    this.currentPlaneSkill = null;

    // 全局出牌计数器：统计所有玩家的出牌次数
    this.totalPlayCount = 0;

    this._resizeCanvas();
    window.addEventListener("resize", () => this._resizeCanvas());

    this._initGame();
    this._bindUI();
    window.requestAnimationFrame((ts) => this._loop(ts));
  }

  _resizeCanvas() {
    const size = Math.min(
      Math.floor(this.canvas.parentElement.clientWidth),
      480
    );
    const cellSize = Math.floor(size / COLS);
    this.cellSize = cellSize;
    this.canvas.width = COLS * cellSize;
    this.canvas.height = ROWS * cellSize;
    this._render();
  }

  _bindUI() {
    this.ui.restartBtn.addEventListener("click", () => {
      this.restart();
    });
    this.ui.overlayRestartBtn.addEventListener("click", () => {
      this.restart();
    });

    this.ui.bgmToggleBtn.addEventListener("click", () => {
      const enabled = this.audio.toggleBgm();
      this.ui.bgmToggleBtn.querySelector("span").textContent = enabled
        ? "关闭背景音乐"
        : "开启背景音乐";
    });

    this.ui.difficultyBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const level = btn.getAttribute("data-difficulty");
        this.setDifficulty(level);
      });
    });

    // 出牌按钮：根据选中的牌型触发对应效果
    if (this.ui.playCardBtn) {
      this.ui.playCardBtn.addEventListener("click", () => {
        this._onPlayCardButtonClicked();
      });
    }

    // GM 指令入口已取消展示与功能绑定
    // if (this.ui.gmStraightBtn) {
    //   this.ui.gmStraightBtn.addEventListener("click", () => {
    //     this._onGmGiveStraightToMain();
    //   });
    // }
  }

  _onPlayCardButtonClicked() {
    if (!this.mainSnake || !this.mainSnake.alive) {
      this.ui.setStatus("主玩家当前无法出牌");
      return;
    }

    const selectedIndices = this.ui.getSelectedCardIndices();

    if (selectedIndices.length === 0) {
      this.ui.setStatus("请先选择要出的牌（点击手牌选中）");
      return;
    }

    // 验证出牌规则
    const validation = this._validateCardPlay(this.mainSnake, selectedIndices);

    if (!validation.valid) {
      this.ui.setStatus(validation.message);
      return;
    }

    // 执行出牌
    this._executeCardPlay(this.mainSnake, selectedIndices, validation.type);
  }

  // GM：给主玩家发四张点数相同的牌（飞机/炸弹测试用）
  _onGmGiveStraightToMain() {
    if (!this.mainSnake || !this.mainSnake.alive) {
      this.ui.setStatus("GM 操作失败：主玩家不存在或已死亡");
      return;
    }

    // 先清空当前手牌与展示牌
    this.mainSnake.hand = [];
    this.mainSnake.cards = [];

    const deck = this.playerDeck;
    if (!deck || !Array.isArray(deck.cards) || deck.cards.length === 0) {
      this.ui.setStatus("GM 操作失败：牌库为空，无法发牌");
      return;
    }

    // 构建按点数分组的映射
    const rankMap = new Map();
    deck.cards.forEach((card, index) => {
      if (!rankMap.has(card.rank)) {
        rankMap.set(card.rank, []);
      }
      rankMap.get(card.rank).push({ card, index });
    });

    // 收集所有点数，随机打乱后依次尝试
    const rankEntries = Array.from(rankMap.entries());
    for (let i = rankEntries.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rankEntries[i], rankEntries[j]] = [rankEntries[j], rankEntries[i]];
    }

    let chosenRank = null;
    let candidates = [];

    for (const [rank, list] of rankEntries) {
      if (list.length >= 4) {
        chosenRank = rank;
        candidates = list.slice(0, 4);
        break;
      }
    }

    if (!chosenRank || candidates.length < 4) {
      this.ui.setStatus("GM 操作失败：牌库中没有任意四张点数相同的牌");
      return;
    }

    // 从牌库中真正抽出这四张牌，加入主玩家手牌与展示牌
    const taken = [];
    // 注意：按照索引从大到小删除，避免下标错位
    const sortedByIndexDesc = [...candidates].sort((a, b) => b.index - a.index);
    for (const entry of sortedByIndexDesc) {
      const idx = entry.index;
      if (idx >= 0 && idx < deck.cards.length) {
        const realCard = deck.cards.splice(idx, 1)[0];
        deck.drawn.push(realCard);
        taken.push(realCard);
      }
    }

    if (!taken.length) {
      this.ui.setStatus("GM 操作失败：从牌库抽取同点数牌失败");
      return;
    }

    this.mainSnake.hand.push(...taken);
    this.mainSnake.cards.push(...taken);
    // 视觉效果：为每张发出的牌增加一格蛇身长度
    this._growSnakeBySegments(this.mainSnake, taken.length);

    // 重新计算属性（红桃加血、梅花速度牌型、抽牌惩罚等）
    this._recalculateDerivedStatsForSnake(this.mainSnake);

    // 更新 UI
    this.ui.updateMainStats(this.mainSnake, this._getTotalSpeed(this.mainSnake));
    this.ui.updatePlayerBoard(
      this.mainSnake,
      this._getTotalSpeed(this.mainSnake),
      this.playerDeck.cards.length
    );

    this.ui.setStatus(`GM：已为主玩家发放四张点数为 ${chosenRank} 的牌`);
  }

  // 验证出牌规则
  _validateCardPlay(snake, indices) {
    if (!snake || !snake.hand || indices.length === 0) {
      return { valid: false, message: "无效的出牌" };
    }

    const cards = indices.map((i) => snake.hand[i]).filter((c) => c);
    if (cards.length !== indices.length) {
      return { valid: false, message: "选中的牌索引无效" };
    }

    const count = cards.length;

    // 1张牌：单张，可以随意出
    if (count === 1) {
      return { valid: true, type: "single", message: "出单张" };
    }

    // 2张牌：必须是对子（相同点数）
    if (count === 2) {
      const rank1 = cards[0].rank;
      const rank2 = cards[1].rank;
      if (rank1 === rank2) {
        return { valid: true, type: "pair", message: "出对子" };
      } else {
        return { valid: false, message: "不满足出牌规则：2张牌必须是对子（相同点数）" };
      }
    }

    // 3张牌：飞机（三张点数相同）或顺子（三张连续点数，且不包含2）
    if (count === 3) {
      const ranks = cards.map((c) => c.rank);
      const values = cards.map((c) => getCardValue(c.rank));

      // 检查飞机（三张点数相同）
      if (ranks[0] === ranks[1] && ranks[1] === ranks[2]) {
        return { valid: true, type: "triple", message: "出飞机（三张）" };
      }

      // 检查顺子（连续点数，且不允许包含2）
      if (this._isValidStraightValues(values, { minLength: 3, allowTwo: false })) {
        return { valid: true, type: "straight", message: "出顺子" };
      }

      return {
        valid: false,
        message:
          "不满足出牌规则：3张牌必须是飞机（三张相同点数）或顺子（连续点数，且不能包含2）",
      };
    }

    // 4张牌：炸弹（四张点数相同）或顺子（连续点数，且不包含2）
    if (count === 4) {
      const ranks = cards.map((c) => c.rank);
      const values = cards.map((c) => getCardValue(c.rank));

      // 检查炸弹（四张点数相同）
      if (
        ranks[0] === ranks[1] &&
        ranks[1] === ranks[2] &&
        ranks[2] === ranks[3]
      ) {
        return { valid: true, type: "bomb", message: "出炸弹" };
      }

      // 检查顺子（统一顺子规则，且不允许包含2）
      if (this._isValidStraightValues(values, { minLength: 4, allowTwo: false })) {
        return { valid: true, type: "straight", message: "出顺子" };
      }

      return {
        valid: false,
        message:
          "不满足出牌规则：4张牌必须是炸弹（四张相同点数）或顺子（连续点数且不能包含2）",
      };
    }

    // 5张及以上：只能是顺子（连续点数，且不包含2）
    if (count >= 5) {
      const values = cards.map((c) => getCardValue(c.rank));

      if (this._isValidStraightValues(values, { minLength: count, allowTwo: false })) {
        return { valid: true, type: "straight", message: "出顺子" };
      }

      return {
        valid: false,
        message:
          "不满足出牌规则：5张及以上的牌只能是顺子（连续点数，且不能包含2）",
      };
    }

    return { valid: false, message: "无效的出牌" };
  }

  // 统一的顺子判定逻辑：基于点数序列判断是否为合法顺子（默认不允许包含2）
  _isValidStraightValues(values, options = {}) {
    if (!Array.isArray(values) || values.length === 0) return false;

    const minLength =
      typeof options.minLength === "number" ? options.minLength : 3;
    const allowTwo = !!options.allowTwo;

    // 去重并排序，避免同一点数多张牌干扰判断
    const uniqueSorted = Array.from(new Set(values)).sort((a, b) => a - b);
    if (uniqueSorted.length < minLength) return false;

    const twoValue = RANK_VALUES["2"];
    // 严格检查：如果包含2（点数15），且不允许2，则返回false
    // 额外检查硬编码的15，防止 RANK_VALUES 被意外修改
    if (!allowTwo && (uniqueSorted.includes(twoValue) || uniqueSorted.includes(15))) {
      return false;
    }

    for (let i = 1; i < uniqueSorted.length; i++) {
      if (uniqueSorted[i] !== uniqueSorted[i - 1] + 1) {
        return false;
      }
    }

    return true;
  }

  // 执行出牌：现在不再直接结算效果，而是构造一个出牌动作入队，由结算管线按时间顺序处理
  _executeCardPlay(snake, indices, playType) {
    if (!snake || !snake.hand || indices.length === 0) return;

    // 记录出牌前手牌快照
    const beforeHandSnapshot = Array.isArray(snake.hand) ? snake.hand.slice() : [];

    // 按索引从大到小排序，避免删除时下标错位
    const sortedIndices = [...indices].sort((a, b) => b - a);
    const removedCards = [];

    for (const idx of sortedIndices) {
      if (idx >= 0 && idx < snake.hand.length) {
        const card = snake.hand[idx];
        removedCards.push(card);
        snake.hand.splice(idx, 1);
      }
    }

    if (!removedCards.length) {
      this.ui.setStatus("出牌失败：无法移除选中的牌");
      return;
    }

    // 从蛇身展示用的cards中移除对应的牌
    if (Array.isArray(snake.cards) && snake.cards.length) {
      for (const card of removedCards) {
        const bodyIndex = snake.cards.indexOf(card);
        if (bodyIndex !== -1) {
          snake.cards.splice(bodyIndex, 1);
        }
      }
    }

    // 视觉效果：根据出牌数量缩短蛇身长度
    this._shrinkSnakeBySegments(snake, removedCards.length);

    // 立即重算一次派生属性（血量 / 速度等），满足“已出的牌不再算手牌”的规则
    this._recalculateDerivedStatsForSnake(snake);

    // 记录出牌后手牌快照
    const afterHandSnapshot = Array.isArray(snake.hand) ? snake.hand.slice() : [];

    // 累加全局出牌计数器
    this.totalPlayCount++;

    // 更新UI显示总出牌次数
    if (this.ui && typeof this.ui.updateTotalPlayCount === "function") {
      this.ui.updateTotalPlayCount(this.totalPlayCount);
    }

    // 仅当出牌者为主玩家时，才清空主玩家的手牌选中状态，避免 AI 出牌时打断玩家当前选择
    if (snake.isMain && this.ui && typeof this.ui.clearSelectedCards === "function") {
      this.ui.clearSelectedCards();
    }

    // 构造出牌动作，精确到毫秒 + 序号，入全局队列
    const now = Date.now();

    let playerName = snake.isMain ? "主玩家" : "AI 玩家";
    if (!snake.isMain && Array.isArray(this.snakes)) {
      const idx = this.snakes.findIndex((s) => s && s.id === snake.id);
      if (idx >= 1) {
        playerName = `AI 玩家 ${idx}`;
      }
    }

    const action = {
      id: `${now}-${++this.playActionSeq}`,
      playerId: snake.id,
      isMain: !!snake.isMain,
      playerName,
      playType,
      cards: removedCards,
      beforeHand: beforeHandSnapshot,
      afterHand: afterHandSnapshot,
      createdAt: now,
      status: "queued", // queued -> executing -> resolved
    };

    if (!Array.isArray(this.playActionQueue)) {
      this.playActionQueue = [];
    }
    this.playActionQueue.push(action);

    // 同时写入出牌历史（历史视图就是动作流的投影）
    this._recordPlayHistory(snake, playType, removedCards, beforeHandSnapshot, afterHandSnapshot);

    // 更新UI：主玩家看板的血量 / 速度 / 牌库剩余
    if (this.mainSnake) {
      this.ui.updatePlayerBoard(
        this.mainSnake,
        this._getTotalSpeed(this.mainSnake),
        this.playerDeck.cards.length
      );
    }
  }

  // 记录主玩家与 AI 玩家出牌历史，完整记录所有出过的牌，方便推算牌库剩余情况
  _recordPlayHistory(snake, playType, cards, beforeHand, afterHand) {
    if (!snake || !Array.isArray(cards) || !cards.length) return;

    const targetArray = snake.isMain ? this.mainPlayHistory : this.aiPlayHistory;
    if (!targetArray) return;

    const simpleCards = cards.map((c) => ({
      rank: c.rank,
      suit: c.suit,
    }));

    const simpleBeforeHand = Array.isArray(beforeHand)
      ? beforeHand.map((c) => ({ rank: c.rank, suit: c.suit }))
      : null;
    const simpleAfterHand = Array.isArray(afterHand)
      ? afterHand.map((c) => ({ rank: c.rank, suit: c.suit }))
      : null;

    // 通过在 snakes 队列中的位置推导 AI 编号：索引 1 -> AI 玩家 1，索引 2 -> AI 玩家 2 ...
    let aiIndex = null;
    let playerName = "主玩家";
    if (!snake.isMain) {
      playerName = "AI 玩家";
      if (Array.isArray(this.snakes)) {
        const idx = this.snakes.findIndex((s) => s && s.id === snake.id);
        if (idx >= 1) {
          aiIndex = idx;
          playerName = `AI 玩家 ${idx}`;
        }
      }
    }

    const entry = {
      playerId: snake.id,
      isMain: !!snake.isMain,
      playerName,
      aiIndex,
      type: playType || "unknown",
      cards: simpleCards,
      beforeHand: simpleBeforeHand,
      afterHand: simpleAfterHand,
      timestamp: Date.now(),
    };

    targetArray.push(entry);

    if (this.ui && typeof this.ui.updatePlayHistory === "function") {
      this.ui.updatePlayHistory(
        this.mainPlayHistory,
        this.aiPlayHistory,
        this.playActionQueue,
        this.ui.historyViewMode
      );
    }
  }

  _playSingleCardEffect(snake, card) {
    const pos = this._findRandomEmptyCell();
    if (!pos) {
      this.ui.setStatus("地图已被占满，暂时无法出牌生成苹果");
      return;
    }

    const isReal = Math.random() < 0.5;
    if (!this.foods) this.foods = [];
    this.foods.push({
      id: this.nextFoodId++,
      x: pos.x,
      y: pos.y,
      kind: "special",
      ownerId: snake.id,
      sourceCard: card,
      isReal,
      isSingleCard: true, // 标记为单张牌生成的苹果
      remainingTimeMs: this.appleLifetimeMs,
    });

    const desc = `${card.rank}${card.suit} 被打出，生成${isReal ? "真" : "假"}苹果`;
    this.ui.setStatus(desc);
  }

  _playPairEffect(snake, cards) {
    const targetApple = this._findNearestFoodForSnake(snake);
    if (!targetApple) {
      this.ui.setStatus("当前场上没有苹果，无法打出对子范围攻击");
      return;
    }

    const value = getCardValue(cards[0].rank);
    const baseRadius = this._mapPairValueToRadius(value);
    const damage = this._mapPairValueToDamage(value);

    if (!this.poisonZones) this.poisonZones = [];
    this.poisonZones.push({
      id: this.nextPoisonZoneId++,
      center: { x: targetApple.x, y: targetApple.y },
      ownerId: snake.id,
      // 基础判定半径（当前圈）
      radius: baseRadius,
      // 动画用最大半径（当前圈的 1.5 倍）
      maxRadius: baseRadius * 1.5,
      currentRadius: baseRadius * 1.5,
      durationMs: this.poisonZoneLifetimeMs,
      elapsedMs: 0,
      damage,
      hasApplied: false,
      hitSnakeIds: new Set(),
    });

    this.ui.setStatus(
      `打出对子 ${cards[0].rank}${cards[0].rank}，在最近的苹果周围引导范围攻击`
    );
  }

  _playComboEffect(snake, cards, playType) {
    // 飞机、炸弹的效果
    if (playType === "triple") {
      // 飞机：进入小鸟抓取 + 选牌动画流程（仅执行一段动画与伤害）
      this._startPlaneSkill(snake, cards, false);
      return;
    }

    if (playType === "bomb") {
      // 炸弹：先按飞机规则结算第一阶段伤害，再追加顺子式跑圈第二段伤害
      this._startPlaneSkill(snake, cards, true);
      return;
    }
  }

  // 飞机技能：小鸟抓取 + 掉落动画 + 选牌展示
  // isFromBomb 为 true 时，表示这是炸弹触发的第一阶段效果
  _startPlaneSkill(caster, cards, isFromBomb = false) {
    this.planeSkill.start(caster, cards, isFromBomb);
  }

  _updatePlaneSkill(delta) {
    this.planeSkill.update(delta);
  }

  _finishPlaneSkill() {
    this.planeSkill.finish();
  }


  // 顺子效果：触发跑马灯攻击
  _playStraightEffect(snake, cards) {
    if (!cards || cards.length < 3) {
      if (this.executingPlayActionId && typeof this._resolvePlayActionById === "function") {
        this._resolvePlayActionById(this.executingPlayActionId);
      }
      return;
    }

    // 计算圈数：3张1圈，4张2圈，5张3圈...
    const laps = cards.length - 2;
    
    // 计算每圈伤害：所有牌点数总和 / 牌张数
    const totalValue = cards.reduce((sum, card) => sum + getCardValue(card.rank), 0);
    const damagePerLap = Math.round(totalValue / cards.length);

    // 抽牌上限：顺子张数 + 顺子中最大牌的点数
    const pointValues = cards.map((card) => getCardValue(card.rank));
    const maxStraightRankValue = pointValues.length
      ? Math.max(...pointValues)
      : 0;
    const straightLength = cards.length;
    const drawLimitValue =
      maxStraightRankValue > 0 ? maxStraightRankValue + straightLength : 0;
    
    // 获取其他玩家（被控制的目标）
    const victims = this.snakes.filter((s) => s.id !== snake.id && s.alive);
    
    if (victims.length === 0) {
      this.ui.setStatus("没有其他玩家可以攻击");
      if (this.executingPlayActionId && typeof this._resolvePlayActionById === "function") {
        this._resolvePlayActionById(this.executingPlayActionId);
      }
      return;
    }
    
    // 创建顺子技能对象并加入队列
    const skill = {
      casterId: snake.id,
      casterName: snake.isMain ? "主玩家" : `AI玩家`,
      casterIsMain: !!snake.isMain,
      laps: laps,
      damagePerLap: damagePerLap,
      victims: victims.map((v) => ({
        snakeId: v.id,
        isMain: v.isMain,
        currentLap: 0,
        totalDamage: 0,
      })),
      isFromBomb: false,
      damageLabel: `每圈伤害 ${damagePerLap}`,
      status: "pending", // pending, active, completed
      // 关联当前正在执行的出牌动作（用于跨多帧技能完成时 resolve 出牌队列）
      sourceActionId: this.executingPlayActionId || null,
      // 顺子抽牌相关参数
      straightLength,
      maxStraightRankValue,
      drawLimitValue,
    };
    
    this.straightSkillQueue.push(skill);
    
    this.ui.setStatus(`${skill.casterName}打出顺子！其他玩家将被限制${laps}圈`);
  }

  // 炸弹第二阶段：根据飞机阶段结果，为存活的受害者追加两圈顺子跑马灯伤害
  _enqueueBombStraightSkill(planeSkill) {
    if (!planeSkill || !Array.isArray(planeSkill.victims)) return;

    const caster = this.snakes.find(s => s.id === planeSkill.casterId);
    if (!caster) return;

    const bombBaseDamage = planeSkill.planeValue || 0;
    if (bombBaseDamage <= 0) return;

    // 应用炸弹倍率
    const finalDamagePerLap = Math.floor(bombBaseDamage * DAMAGE_MULTIPLIERS.BOMB);

    // 只对第一阶段结算后仍然存活的受害者追加跑圈伤害
    const victims = planeSkill.victims
      .map(info => this.snakes.find(s => s.id === info.snakeId && s.alive))
      .filter(snake => !!snake);

    if (!victims.length) {
      this.ui.setStatus("炸弹追加跑圈阶段：没有存活的目标玩家");
      return;
    }

    const straightLength = 4; // 炸弹顺子阶段等效为长度为4的顺子
    const maxStraightRankValue = bombBaseDamage;
    const drawLimitValue =
      maxStraightRankValue > 0 ? maxStraightRankValue + straightLength : 0;

    const skill = {
      casterId: caster.id,
      casterName: caster.isMain ? "主玩家" : `AI玩家`,
      casterIsMain: !!caster.isMain,
      laps: 2, // 炸弹视为四张牌的顺子，触发跑两圈
      damagePerLap: finalDamagePerLap,
      victims: victims.map((v) => ({
        snakeId: v.id,
        isMain: v.isMain,
        currentLap: 0,
        totalDamage: 0,
      })),
      isFromBomb: true,
      damageLabel: `炸弹顺子：每圈伤害 ${finalDamagePerLap}`,
      status: "pending", // pending, active, completed
      // 炸弹动作要等第二阶段（顺子跑圈 + 抽牌 UI）结束才算完成
      sourceActionId: planeSkill.sourceActionId || this.executingPlayActionId || null,
      straightLength,
      maxStraightRankValue,
      drawLimitValue,
    };

    this.straightSkillQueue.push(skill);
    this.ui.setStatus(`${skill.casterName}的炸弹引发顺子追加效果，其他玩家将被罚跑2圈`);
  }

  _playCardForSnake(snake) {
    if (!snake || !snake.alive) {
      if (snake && snake.isMain) {
        this.ui.setStatus("主玩家当前无法出牌");
      }
      return;
    }

    if (!snake.hand || snake.hand.length === 0) {
      if (snake.isMain) {
        this.ui.setStatus("当前没有可出的手牌");
      }
      return;
    }

    // 新版 AI 出牌逻辑：
    // 1）先根据血量 / 速度 / 护盾潜力评估当前局势（含扭转模式 comeback）；
    // 2）枚举所有可行的牌型组合（单张、对子、顺子、飞机、炸弹）；
    // 3）为每种组合打分：综合考虑攻击收益、丢失的护盾（黑桃/方片）、
    //    红心回复潜力、梅花速度牌型潜力以及减负带来的速度提升；
    // 4）在不同局势模式下（防御/均衡/激进/扭转），动态调整权重，
    //    例如在危险/防御模式下更珍惜黑桃与方片，在扭转模式下敢于用炸弹或飞机搏命。
    const situation = this._aiEvaluateSituation(snake);
    const combos = this._aiEnumerateCombos(snake);
    if (!combos.length) {
      return;
    }

    let bestCombo = null;
    let bestScore = -Infinity;

    for (const combo of combos) {
      const score = this._aiScoreCombo(snake, combo, situation);
      if (score > bestScore) {
        bestScore = score;
        bestCombo = combo;
      }
    }

    // 设定不同模式下的出牌阈值：
    // - 防御模式：只有当组合价值足够高时才出牌，避免乱花护盾；
    // - 均衡模式：略偏保守；
    // - 激进模式：略微放宽；
    // - 扭转模式：允许为大招付出更大代价，宁可略亏护盾也要争取机会。
    let threshold = -5;
    if (situation.mode === "defensive") threshold = 5;
    if (situation.mode === "balanced") threshold = 0;
    if (situation.mode === "aggressive") threshold = -2;
    if (situation.mode === "comeback") threshold = -20;

    if (!bestCombo || bestScore < threshold) {
      return;
    }

    // 使用通用出牌入口执行效果，与主玩家规则保持完全一致
    const indices = bestCombo.indices.slice().sort((a, b) => a - b);
    const validation = this._validateCardPlay(snake, indices);
    if (!validation.valid) {
      // 理论上不应出现非法组合，如出现则退化为老逻辑：随机打一张单牌苹果
      const randomIndex = Math.floor(Math.random() * snake.hand.length);
      this._playSingleCardAsApple(snake, randomIndex);
      return;
    }

    this._executeCardPlay(snake, indices, validation.type);
  }

  /**
   * 估算当前 AI 的整体护盾储备（黑桃/方片重点，其次考虑梅花/红心），用于局势判断。
   *
   * @param {Snake} snake
   */
  _estimateShieldScore(snake) {
    return this.aiEngine.estimateShieldScore(snake);
  }

  /**
   * 估算单张牌作为护盾时的价值（与舍牌策略保持一致的倍率）。
   *
   * @param {any} card
   */
  _estimateShieldValue(card) {
    return this.aiEngine.estimateShieldValue(card);
  }

  /**
   * 评估当前局势：血量、速度、护盾储备以及与其他玩家的差距，给出 AI 模式。
   *
   * 说明：实现已迁移到 `SnakeAIEngine`，这里保留同名方法作为兼容入口。
   *
   * @param {Snake} snake
   */
  _aiEvaluateSituation(snake) {
    return this.aiEngine.evaluateSituation(this, snake);
  }

  /**
   * 构建一个通用的 AI 组合对象，便于后续统一评分。
   *
   * @param {string} type
   * @param {number} mainRankValue
   * @param {number[]} indices
   * @param {any[]} cards
   */
  _aiBuildCombo(type, mainRankValue, indices, cards) {
    return this.aiEngine.buildCombo(type, mainRankValue, indices, cards);
  }

  /**
   * 枚举 AI 当前手牌中所有“合理”的出牌组合：单张、对子、顺子、飞机、炸弹。
   *
   * 说明：实现已迁移到 `SnakeAIEngine`，这里保留同名方法作为兼容入口。
   *
   * @param {Snake} snake
   */
  _aiEnumerateCombos(snake) {
    return this.aiEngine.enumerateCombos(this, snake);
  }

  /**
   * 估算敌方平均手牌数量，用于评估飞机/炸弹的爆发潜力。
   *
   * @param {Snake} snake
   */
  _aiEstimateAverageEnemyHandSize(snake) {
    return this.aiEngine.estimateAverageEnemyHandSize(this, snake);
  }

  /**
   * 为每个可行出牌组合打分：越高越优先。
   *
   * 说明：实现已迁移到 `SnakeAIEngine`，这里保留同名方法作为兼容入口。
   *
   * @param {Snake} snake
   * @param {any} combo
   * @param {any} situation
   */
  _aiScoreCombo(snake, combo, situation) {
    return this.aiEngine.scoreCombo(this, snake, combo, situation);
  }


  _playSingleCardAsApple(snake, handIndex) {
    if (!snake.hand || handIndex < 0 || handIndex >= snake.hand.length) return;
    const usedCard = snake.hand[handIndex];
    if (!usedCard) return;

    // 从手牌中移除，同时从蛇身展示用的 cards 中移除对应那一张牌
    snake.hand.splice(handIndex, 1);
    if (Array.isArray(snake.cards) && snake.cards.length) {
      const bodyIndex = snake.cards.indexOf(usedCard);
      if (bodyIndex !== -1) {
        snake.cards.splice(bodyIndex, 1);
      }
    }
    
    // 重新计算属性并同步蛇身长度（_recalculateDerivedStatsForSnake 会自动根据 hand.length 调整 segments）
    this._recalculateDerivedStatsForSnake(snake);

    const pos = this._findRandomEmptyCell();
    if (!pos) {
      // 地图已满，无法生成苹果，将牌退回手牌和蛇身展示
      snake.hand.splice(handIndex, 0, usedCard);
      if (Array.isArray(snake.cards)) {
        snake.cards.push(usedCard);
      }
      this._recalculateDerivedStatsForSnake(snake);
      this.ui.setStatus("地图已被占满，暂时无法出牌生成苹果");
      return;
    }

    const isReal = Math.random() < 0.5;
    if (!this.foods) this.foods = [];
    this.foods.push({
      id: this.nextFoodId++,
      x: pos.x,
      y: pos.y,
      kind: "special",
      ownerId: snake.id,
      sourceCard: usedCard,
      isReal,
      isSingleCard: true, // 标记为单张牌生成的苹果
      remainingTimeMs: this.appleLifetimeMs,
    });

    // 注意：此处不再调用 _shrinkSnakeBySegments，因为 _recalculateDerivedStatsForSnake 已经完成了同步

    if (snake.isMain) {
      const desc = `${usedCard.rank}${usedCard.suit} 被打出，生成${isReal ? "真" : "假"}苹果`;
      this.ui.setStatus(desc);
    }
  }

  _playPairAsPoisonZone(snake, pairInfo) {
    if (!pairInfo || !pairInfo.indices || pairInfo.indices.length < 2) {
      return false;
    }

    // 需要场上存在至少一个苹果，才能在最近苹果附近引导范围攻击
    const targetApple = this._findNearestFoodForSnake(snake);
    if (!targetApple) {
      return false;
    }

    // 从手牌中移除这两张牌（按索引从大到小删除，避免下标错位），并同步从蛇身展示用的 cards 中移除
    const sortedIndices = [...pairInfo.indices].sort((a, b) => b - a);
    const removedCards = [];
    for (const idx of sortedIndices) {
      if (idx >= 0 && idx < snake.hand.length) {
        const card = snake.hand[idx];
        removedCards.push(card);
        snake.hand.splice(idx, 1);
      }
    }
    if (!removedCards.length) {
      return false;
    }

    if (Array.isArray(snake.cards) && snake.cards.length) {
      for (const card of removedCards) {
        const bodyIndex = snake.cards.indexOf(card);
        if (bodyIndex !== -1) {
          snake.cards.splice(bodyIndex, 1);
        }
      }
    }

    // 重新计算属性并同步蛇身长度
    this._recalculateDerivedStatsForSnake(snake);

    const value = getCardValue(pairInfo.rank);
    const baseRadius = this._mapPairValueToRadius(value);
    const damage = this._mapPairValueToDamage(value);

    if (!this.poisonZones) this.poisonZones = [];
    this.poisonZones.push({
      id: this.nextPoisonZoneId++,
      center: { x: targetApple.x, y: targetApple.y },
      ownerId: snake.id,
      radius: baseRadius,
      maxRadius: baseRadius * 1.5,
      currentRadius: baseRadius * 1.5,
      durationMs: this.poisonZoneLifetimeMs,
      elapsedMs: 0,
      damage,
      hasApplied: false,
    });

    // 注意：此处不再调用 _shrinkSnakeBySegments，因为 _recalculateDerivedStatsForSnake 已经完成了同步

    if (snake.isMain) {
      this.ui.setStatus(
        `打出对子 ${pairInfo.rank}${pairInfo.rank}，在最近的苹果周围引导范围攻击`
      );
    }
    return true;
  }

  _mapPairValueToRadius(cardValue) {
    // 将点数 3-15 线性映射到半径 2-6（格子）
    const minRank = 3;
    const maxRank = 15;
    const minRadius = 2;
    const maxRadius = 6;
    const clamped = Math.min(Math.max(cardValue, minRank), maxRank);
    const t = (clamped - minRank) / (maxRank - minRank || 1);
    return Math.round(minRadius + t * (maxRadius - minRadius));
  }

  _mapPairValueToDamage(cardValue) {
    // 对子一次性伤害：直接使用第一张牌点数；2 视作 14 点
    if (typeof cardValue !== "number") return 0;
    let damage = Math.floor(cardValue);
    if (damage === 15) {
      damage = 14;
    }
    return damage > 0 ? damage : 0;
  }

  _createSnakes() {
    this.snakes = [];
    
    // 使用配置的颜色
    const colors = SNAKE_COLORS;

    const centerY = Math.floor(this.gridHeight / 2);
    const startX = Math.floor(this.gridWidth / 2) - 2;

    // 创建主玩家（始终使用第一个颜色）
    const main = new Snake("player-1", colors[0], true);
    main.initAt(startX + 2, centerY);
    this.snakes.push(main);
    this.mainSnake = main;

    // 根据配置创建AI玩家
    const aiCount = AI_CONFIG.COUNT;
    const spacing = Math.floor(this.gridHeight / (aiCount + 1));
    
    for (let i = 0; i < aiCount; i++) {
      const aiY = spacing * (i + 1);
      const colorIndex = (i + 1) % colors.length; // 循环使用颜色
      const bot = new Snake(`player-${i + 2}`, colors[colorIndex], false);
      bot.initAt(startX + 2, aiY);
      this.snakes.push(bot);
    }
  }

  _initGame() {
    this.gameOver = false;
    this.running = true;
    this.ui.hideOverlay();
    this.ui.setStatus("游戏进行中");

    if (this.playerDeck) {
      this.playerDeck.reset();
    }
    if (this.aiDeck) {
      this.aiDeck.reset();
    }

    // 重置苹果与范围攻击光圈
    this.foods = [];
    this.poisonZones = [];
    this.nextFoodId = 1;
    this.nextPoisonZoneId = 1;

    // 重置扣血飘字
    this.damageTexts = [];

    // 重置顺子技能队列
    this.straightSkillQueue = [];
    this.currentStraightSkill = null;
    this.isProcessingStraight = false;

    // 重置出牌动作队列
    this.playActionQueue = [];
    this.playActionSeq = 0;

    // 重置全局出牌计数器
    this.totalPlayCount = 0;

    this._createSnakes();

    // 初始化一次抗伤进度的 UI 显示比例
    this._updateShieldUiState();

    // 重置出牌历史
    if (Array.isArray(this.mainPlayHistory)) {
      this.mainPlayHistory.length = 0;
    }
    if (Array.isArray(this.aiPlayHistory)) {
      this.aiPlayHistory.length = 0;
    }
    if (Array.isArray(this.playActionQueue)) {
      this.playActionQueue.length = 0;
    }
    if (this.ui && typeof this.ui.updatePlayHistory === "function") {
      this.ui.updatePlayHistory(
        this.mainPlayHistory,
        this.aiPlayHistory,
        this.playActionQueue,
        this.ui.historyViewMode
      );
    }

    // 初始化显示用速度
    for (const snake of this.snakes) {
      snake.displaySpeed = this._getTotalSpeed(snake);
    }

    this.ui.updatePlayers(this.snakes);
    if (this.mainSnake) {
      this.ui.updateMainStats(
        this.mainSnake,
        this._getTotalSpeed(this.mainSnake)
      );
      this.ui.updatePlayerBoard(
        this.mainSnake,
        this._getTotalSpeed(this.mainSnake),
        this.playerDeck.cards.length
      );
    }

    // 首轮生成苹果
    this._startNewAppleRound();
    this._render();
  }

  restart() {
    this.lastTickTime = 0;
    this.audio.stopBgm();
    if (this.audio.bgmEnabled) {
      this.audio.toggleBgm();
      this.audio.toggleBgm();
    }
    this._initGame();
  }

  setDifficulty(level) {
    if (!DIFFICULTY_SPEED[level]) return;
    this.difficulty = level;
    this.baseInterval = DIFFICULTY_SPEED[level];
    this.ui.highlightDifficulty(level);
  }

  // 计算某条蛇当前的总速度（基础速度 + buff - 抽牌惩罚，下限为 1）
  _getTotalSpeed(snake) {
    const base = snake.baseSpeed ?? 8;
    const buff = snake.speedBuff ?? 0;
    const penalty = snake.speedPenalty ?? 0;
    const raw = base + buff - penalty;
    return raw < 1 ? 1 : raw;
  }

  // 根据当前难度与总速度，换算移动一格所需的时间间隔（毫秒）
  _getStepIntervalForSnake(snake) {
    const speed = this._getTotalSpeed(snake);
    const safeSpeed = speed <= 0 ? 1 : speed;
    // 基础间隔对应总速度为 8 时的节奏
    return (this.baseInterval * 8) / safeSpeed;
  }

  _findRandomEmptyCell() {
    const occupied = new Set();
    for (const snake of this.snakes) {
      if (!snake.alive) continue;
      for (const seg of snake.segments) {
        occupied.add(`${seg.x},${seg.y}`);
      }
    }
    if (this.foods && this.foods.length) {
      for (const apple of this.foods) {
        occupied.add(`${apple.x},${apple.y}`);
      }
    }

    const emptyCells = [];
    for (let y = 0; y < this.gridHeight; y++) {
      for (let x = 0; x < this.gridWidth; x++) {
        const key = `${x},${y}`;
        if (!occupied.has(key)) emptyCells.push({ x, y });
      }
    }
    if (!emptyCells.length) {
      return null;
    }
    const idx = Math.floor(Math.random() * emptyCells.length);
    return emptyCells[idx];
  }

  _startNewAppleRound() {
    if (this.gameOver) return;
    const applesPerRound = APPLE_CONFIG.COUNT_PER_ROUND; // 使用配置的苹果数量
    if (!this.foods) this.foods = [];
    for (let i = 0; i < applesPerRound; i++) {
      const pos = this._findRandomEmptyCell();
      if (!pos) {
        this._endGame(true);
        return;
      }
      this.foods.push({
        id: this.nextFoodId++,
        x: pos.x,
        y: pos.y,
        kind: "normal",
        ownerId: null,
        sourceCard: null,
        isReal: true,
        remainingTimeMs: this.appleLifetimeMs,
      });
    }
  }

  _updateApples(delta) {
    if (!this.foods || !this.foods.length) {
      // 场上没有任何苹果时，立即开启新一轮
      this._startNewAppleRound();
      return;
    }

    const expiredIds = [];
    for (const apple of this.foods) {
      if (!apple) continue;
      if (typeof apple.remainingTimeMs !== "number" || !Number.isFinite(apple.remainingTimeMs)) {
        apple.remainingTimeMs = this.appleLifetimeMs;
      }

      apple.remainingTimeMs -= delta;
      if (apple.remainingTimeMs <= 0) {
        expiredIds.push(apple.id);
      }
    }

    if (expiredIds.length) {
      const idSet = new Set(expiredIds);
      this.foods = this.foods.filter((apple) => !idSet.has(apple.id));
    }

    // 当场上所有苹果都消失时，开启下一轮刷新
    if (!this.foods.length) {
      this._startNewAppleRound();
    }
  }

  _updatePoisonZones(delta) {
    if (!this.poisonZones || !this.poisonZones.length) return;

    const remain = [];
    for (const zone of this.poisonZones) {
      const duration = zone.durationMs || this.poisonZoneLifetimeMs;
      zone.elapsedMs = (zone.elapsedMs || 0) + delta;

      const progress = Math.min(zone.elapsedMs / duration, 1);
      const baseRadius = zone.radius || 0;
      const maxRadius = zone.maxRadius || (baseRadius ? baseRadius * 1.5 : 0);

      // 从放大后的半径缓慢收缩到基础半径
      const startRadius = maxRadius || baseRadius;
      const endRadius = baseRadius;
      if (startRadius > 0) {
        zone.currentRadius =
          endRadius + (startRadius - endRadius) * (1 - progress);
      }

      // 在光圈存续期间，只要蛇头第一次进入范围就立即扣血一次
      if (!zone.hitSnakeIds) {
        zone.hitSnakeIds = new Set();
      }
      for (const snake of this.snakes) {
        if (!snake.alive) continue;
        if (snake.id === zone.ownerId) continue; // 不伤害施法者
        const head = snake.head();
        if (!head) continue;
        const key = snake.id;
        if (!zone.hitSnakeIds.has(key) && this._isPointInsidePoisonZone(head.x, head.y, zone)) {
          const casterSnake = this.snakes.find((s) => s.id === zone.ownerId && s.alive) || null;
          this._applyDamageToSnake(snake, zone.damage || 0, casterSnake);
          zone.hitSnakeIds.add(key);
        }
      }

      if (zone.elapsedMs < duration) {
        remain.push(zone);
      }
    }

    this.poisonZones = remain;
  }

  // 根据血量与速度评估 AI 当前所处状态：安全 / 警戒 / 危险
  _evaluateSnakeState(snake) {
    const maxHp = snake.maxHp > 0 ? snake.maxHp : 1;
    const hpRatio = Math.max(0, Math.min(1, snake.hp / maxHp));
    const totalSpeed = this._getTotalSpeed(snake);

    if (hpRatio <= 0.35 || totalSpeed <= 1.5) {
      return "danger";
    }
    if (hpRatio <= 0.65 || totalSpeed <= 2.5) {
      return "warning";
    }
    return "safe";
  }

  // 统计当前手牌中"可以舍弃的牌"（非红桃且非梅花），用来判断是否有相对安全的出牌目标
  _countDisposableCards(snake) {
    if (!snake || !Array.isArray(snake.hand)) return 0;
    return snake.hand.filter(
      (card) => card.suit !== "♥" && card.suit !== "♣"
    ).length;
  }

  // 判断当前时刻 AI 是否应该尝试出牌
  _shouldAiPlayCardNow(snake) {
    if (!snake || !snake.alive || snake.isMain) return false;
    if (!Array.isArray(snake.hand) || snake.hand.length === 0) return false;

    const state = this._evaluateSnakeState(snake);
    const handSize = snake.hand.length;
    const totalSpeed = this._getTotalSpeed(snake);
    const disposable = this._countDisposableCards(snake);

    // 手上全是红桃 / 梅花：通常视为宝贵资源，只有在手牌极多且不处于危险时才考虑丢弃
    if (disposable === 0) {
      return handSize >= 10 && state !== "danger";
    }

    if (state === "danger") {
      // 命悬一线时，优先保命：只有在手牌过多明显拖慢速度时才扔掉一些"垃圾牌"
      return handSize >= 7 && totalSpeed < 2.5;
    }

    if (state === "warning") {
      // 警戒状态：在手牌较多或速度偏慢时，适度瘦身
      if (handSize >= 5) return true;
      return totalSpeed < 3.5;
    }

    // 安全状态：以维持顺畅节奏为主，不让手牌堆得太多
    if (handSize >= 3) return true;
    return totalSpeed < 4.5;
  }

  _updateAiSkills(delta) {
    if (!this.snakes || !this.snakes.length) return;

    for (const snake of this.snakes) {
      if (!snake.alive || snake.isMain) continue;
      snake.aiSkillTimer = (snake.aiSkillTimer ?? 0) + delta;

      // 根据当前状态动态调整"思考间隔"，安全时更积极，危险时更保守
      const state = this._evaluateSnakeState(snake);
      const baseInterval = 2000; // 基准 2 秒
      let interval = baseInterval;
      if (state === "safe") {
        interval = 1800;
      } else if (state === "warning") {
        interval = 2200;
      } else {
        interval = 2600;
      }

      if (snake.aiSkillTimer < interval) continue;

      if (this._shouldAiPlayCardNow(snake)) {
        this._playCardForSnake(snake);
      }

      snake.aiSkillTimer = 0;
    }
  }

  _findNearestFoodForSnake(snake) {
    if (!this.foods || !this.foods.length) return null;
    const head = snake.head();
    if (!head) return null; // 防御性检查
    let best = null;
    for (const apple of this.foods) {
      const dist =
        Math.abs(apple.x - head.x) + Math.abs(apple.y - head.y);
      if (!best || dist < best.dist) {
        best = { apple, dist };
      }
    }
    return best ? best.apple : null;
  }

  _loop(timestamp) {
    if (!this.lastTickTime) this.lastTickTime = timestamp;

    // 避免长时间卡顿/切后台导致 delta 过大，从而让倒计时/移动在一帧内“跳完”
    let delta = timestamp - this.lastTickTime;
    if (delta > 100) delta = 100;

    this.lastTickTime = timestamp;

    if (this.running && !this.gameOver) {
      this._update(delta);
      this._render();
    }

    window.requestAnimationFrame((ts) => this._loop(ts));
  }

  _update(delta) {
    if (this.gameOver) return;

    // 更新扣血飘字动画
    this._updateDamageTexts(delta);

    // 先处理出牌动作队列：谁先入队谁先结算
    this._processPlayActionQueue(delta);

    // 技能系统更新（保守拆分：保持顺子 -> 飞机 的更新顺序不变）
    this.skillSystem.update(delta);


    // 如果正在处理顺子技能，暂停苹果刷新和普通移动
    if (this.isProcessingStraight && this.currentStraightSkill && this.currentStraightSkill.status === "active") {
      // 跑马灯期间不更新苹果、范围攻击光圈等普通逻辑
      this.ui.updatePlayers(this.snakes);
      if (this.mainSnake) {
        this.ui.updateMainStats(
          this.mainSnake,
          this._getTotalSpeed(this.mainSnake)
        );
        this.ui.updatePlayerBoard(
          this.mainSnake,
          this._getTotalSpeed(this.mainSnake),
          this.playerDeck.cards.length
        );
      }
      return;
    }

    // 更新苹果倒计时与轮次
    this._updateApples(delta);

    const aliveSnakes = this.snakes.filter((s) => s.alive);
    if (!aliveSnakes.length) {
      return;
    }

    // 当场内只剩下主玩家时，判定主玩家获胜并结束游戏
    if (
      this.mainSnake &&
      this.mainSnake.alive &&
      aliveSnakes.length === 1 &&
      aliveSnakes[0] === this.mainSnake &&
      !this.gameOver
    ) {
      this._endGame(true);
      return;
    }

    // 根据本帧经过时间推进每条蛇的移动节奏
    for (const snake of aliveSnakes) {
      // 被控制的蛇不进行普通移动
      if (snake.isControlledByStraight) continue;
      snake.moveTimer += delta;
    }

    // 按需多次移动（例如速度很高时，一帧可能移动多格）
    for (const snake of aliveSnakes) {
      // 被控制的蛇不进行普通移动
      if (snake.isControlledByStraight) continue;
      
      const stepInterval = this._getStepIntervalForSnake(snake);
      while (snake.moveTimer >= stepInterval) {
        this._moveSnakeOnce(snake);
        snake.moveTimer -= stepInterval;
        if (this.gameOver) break;
      }
      // 记录用于 UI 展示的速度
      snake.displaySpeed = this._getTotalSpeed(snake);
    }

    // 让 AI 玩家在合适的节奏下自动使用手牌技能
    this._updateAiSkills(delta);

    // 更新对子范围攻击光圈
    this._updatePoisonZones(delta);

    this.ui.updatePlayers(this.snakes);
    if (this.mainSnake) {
      this.ui.updateMainStats(
        this.mainSnake,
        this._getTotalSpeed(this.mainSnake)
      );
      this.ui.updatePlayerBoard(
        this.mainSnake,
        this._getTotalSpeed(this.mainSnake),
        this.playerDeck.cards.length
      );
    }
  }

  _moveSnakeOnce(snake) {
    if (!snake.alive || this.gameOver) return;

    // 自动寻路决定下一步方向（基于最近的苹果）
    const nextDir = this._computeNextDirection(snake);
    if (nextDir) {
      snake.direction = nextDir;
    }

    const head = snake.head();
    if (!head) return; // 防御性检查

    let newHead = {
      x: head.x + snake.direction.x,
      y: head.y + snake.direction.y,
    };

    // 撞到边界时，按照"反弹"规则调整方向，再重新计算一次
    if (
      newHead.x < 0 ||
      newHead.x >= this.gridWidth ||
      newHead.y < 0 ||
      newHead.y >= this.gridHeight
    ) {
      if (snake.direction === DIRECTIONS.left) {
        snake.direction = DIRECTIONS.right;
      } else if (snake.direction === DIRECTIONS.right) {
        snake.direction = DIRECTIONS.left;
      } else if (snake.direction === DIRECTIONS.up) {
        snake.direction = DIRECTIONS.down;
      } else if (snake.direction === DIRECTIONS.down) {
        snake.direction = DIRECTIONS.up;
      }

      const currentHead = snake.head();
      if (!currentHead) return; // 防御性检查

      newHead = {
        x: currentHead.x + snake.direction.x,
        y: currentHead.y + snake.direction.y,
      };

      // 再次确保不会越界，如果仍然越界则停在原地
      if (
        newHead.x < 0 ||
        newHead.x >= this.gridWidth ||
        newHead.y < 0 ||
        newHead.y >= this.gridHeight
      ) {
        return;
      }
    }

    // 头部前进
    snake.segments.unshift(newHead);

    // 检查是否吃到苹果（只处理效果，不再通过吃苹果直接增长身体）
    if (this.foods && this.foods.length) {
      const index = this.foods.findIndex(
        (apple) => apple.x === newHead.x && apple.y === newHead.y
      );
      if (index !== -1) {
        const apple = this.foods[index];
        const isOwnSingleSpecialApple =
          apple.kind === "special" && apple.isSingleCard && apple.ownerId === snake.id;

        // 自己投放的单张特殊苹果：当作普通空格走过，不触发任何效果，也不移除苹果
        if (!isOwnSingleSpecialApple) {
          this.foods.splice(index, 1);
          this._onSnakeEatsApple(snake, apple);
        }
      }
    }

    // 无论是否吃到苹果，都按"头进尾出"的规则移动一格。
    // 蛇身的增长 / 缩短完全由抽牌（_growSnakeBySegments）和出牌（_shrinkSnakeBySegments）控制。
    snake.segments.pop();

    // 主玩家在任意时刻血量降为 0，则立即结束游戏
    if (snake.isMain && snake.hp <= 0 && !this.gameOver) {
      snake.hp = 0;
      snake.alive = false;
      this._endGame(false);
    }
  }

  // 视觉效果：抽牌/出牌时改变蛇身长度的辅助函数
  _growSnakeBySegments(snake, count = 1) {
    if (!snake || !Array.isArray(snake.segments) || !snake.segments.length) return;
    const tail = snake.segments[snake.segments.length - 1];
    for (let i = 0; i < count; i++) {
      snake.segments.push({ x: tail.x, y: tail.y });
    }
  }

  _shrinkSnakeBySegments(snake, count = 1) {
    if (!snake || !Array.isArray(snake.segments)) return;
    // 直接移除尾部节点以缩短蛇身
    // 保持至少长度为 1，避免蛇完全消失（虽然逻辑上可能允许，但为了安全起见保留头）
    for (let i = 0; i < count; i++) {
      if (snake.segments.length > 1) {
        snake.segments.pop();
      }
    }
  }

  // 通用扣血逻辑：应用伤害并触发飘字与主玩家死亡判定
  // 新规则：当伤害值大于等于当前血量时，按「黑桃 → 方片 → 梅花 → 红桃」顺序舍牌抵消伤害
  // 额外规则：当有施法者时，被舍弃的牌会转移到施法者手中
  _applyDamageToSnake(snake, damage, caster = null) {
    if (!snake || !snake.alive) return false;
    const amount = Math.max(0, Math.floor(damage));
    if (amount <= 0) return false;

    let finalDamage = amount;
    let shieldInfo = null;

    // 只要这一击可能致死（伤害值大于等于当前血量），就触发舍牌策略
    if (snake.hp <= amount) {
      shieldInfo = this._applyDamageWithDiscardStrategy(snake, amount, caster);
      if (shieldInfo && typeof shieldInfo.finalDamage === "number") {
        finalDamage = Math.max(0, Math.floor(shieldInfo.finalDamage));
      }
    }

    if (finalDamage > 0) {
      snake.hp -= finalDamage;
    }

    // 在蛇头位置生成红色"-伤害值"飘字（只对实际扣除的伤害展示）
    if (finalDamage > 0) {
      const head = snake.head();
      if (head) {
        if (!this.damageTexts) this.damageTexts = [];
        this.damageTexts.push({
          x: head.x,
          y: head.y,
          value: finalDamage,
          elapsedMs: 0,
          durationMs: 2000,
        });
      }
    }

    // 若本次扣血发生在顺子跑圈结算中，记录该顺子有过实际伤害，用于后续节奏控制
    if (finalDamage > 0 && this._isStraightContext && this.currentStraightSkill) {
      this.currentStraightSkill.hadDamage = true;
    }

    // 若通过舍牌抵消了部分或全部伤害，在界面上给出简要提示
    if (
      shieldInfo &&
      shieldInfo.blocked > 0 &&
      this.ui &&
      typeof this.ui.showFloatingMessage === "function"
    ) {
      const text = shieldInfo.discardedCount > 0
        ? `通过舍弃${shieldInfo.discardedCount}张牌，抵消了 ${shieldInfo.blocked} 点伤害`
        : `抵消了 ${shieldInfo.blocked} 点伤害`;
      this.ui.showFloatingMessage(text);
    }

    if (snake.hp <= 0) {
      snake.hp = 0;
      snake.alive = false;
      if (snake.isMain && !this.gameOver) {
        this._endGame(false);
      }
      return true;
    }
    return false;
  }

  // 按花色优先级执行舍牌策略：
  // 黑桃(♠) → 方片(♦) → 梅花(♣) → 红桃(♥)
  // 每张牌提供的抗伤值 = 牌点数 × 对应花色系数
  // 黑桃 1.8 倍、方片 1.5 倍、梅花 1.2 倍、红桃 1 倍
  // 新规则：当存在施法者且不是自己时，每张舍弃的牌还会为施法者带来额外收益：
  //  - 若牌点数 ≥ 当前总出牌次数 totalPlayCount，则立即为施法者额外发一张牌；
  //  - 若牌点数 < 当前总出牌次数，则按牌点数 × SHIELD_PROGRESS_COEFF 累积到施法者的抗伤进度条，
  //    当进度 ≥ totalPlayCount 时，从施法者牌库额外摸一张牌，并将进度清零重新累计。
  _applyDamageWithDiscardStrategy(snake, amount, caster) {
    if (!snake || !Array.isArray(snake.hand) || !snake.hand.length) {
      return { finalDamage: amount, blocked: 0, discardedCount: 0 };
    }

    const multipliers = {
      "♠": 1.8,
      "♦": 1.5,
      "♣": 1.2,
      "♥": 1.0,
    };
    const suitOrder = ["♠", "♦", "♣", "♥"];

    let blocked = 0;
    const toDiscard = [];

    // 先将手牌按花色分组，遵循指定优先级依次消耗
    const cardsBySuit = new Map();
    for (const card of snake.hand) {
      const suit = card.suit;
      if (!cardsBySuit.has(suit)) {
        cardsBySuit.set(suit, []);
      }
      cardsBySuit.get(suit).push(card);
    }

    for (const suit of suitOrder) {
      const group = cardsBySuit.get(suit);
      if (!group || !group.length) continue;

      const mul = multipliers[suit] || 1;
      // 按原始顺序遍历该花色的牌
      for (const card of group) {
        const value = getCardValue(card.rank);
        if (!value || value <= 0) continue;
        const shield = Math.floor(value * mul);
        if (shield <= 0) continue;

        toDiscard.push(card);
        blocked += shield;

        // 当累计抗伤值已足以完全抵消本次伤害时，停止继续舍牌
        if (blocked >= amount) {
          break;
        }
      }

      if (blocked >= amount) {
        break;
      }
    }

    if (!toDiscard.length) {
      return { finalDamage: amount, blocked: 0, discardedCount: 0 };
    }

    // 从手牌与蛇身展示牌中真正移除被舍弃的牌
    for (const card of toDiscard) {
      if (Array.isArray(snake.hand)) {
        const idx = snake.hand.indexOf(card);
        if (idx !== -1) {
          snake.hand.splice(idx, 1);
        }
      }
      if (Array.isArray(snake.cards) && snake.cards.length) {
        const bodyIdx = snake.cards.indexOf(card);
        if (bodyIdx !== -1) {
          snake.cards.splice(bodyIdx, 1);
        }
      }
    }

    // 视觉效果：根据舍弃的牌数量缩短蛇身长度
    this._shrinkSnakeBySegments(snake, toDiscard.length);

    // 舍牌会改变红心加血与梅花速度牌型等派生属性，统一重算
    this._recalculateDerivedStatsForSnake(snake);

    // 当存在合法施法者时，根据受击玩家本次舍弃的牌为其累积进度或立即发牌
    const hasValidCaster = caster && caster !== snake && caster.alive;
    if (hasValidCaster) {
      for (const card of toDiscard) {
        const cardValue = getCardValue(card.rank);
        if (!cardValue || cardValue <= 0) continue;

        // 出牌次数为 0 时不触发进度或奖励，避免在未出牌的情况下通过环境伤害白嫖牌
        if (!this.totalPlayCount || this.totalPlayCount <= 0) {
          continue;
        }

        if (cardValue >= this.totalPlayCount) {
          // 单张牌点数足够高：直接为施法者额外发一张牌
          const casterDeck = caster.isMain ? this.playerDeck : this.aiDeck;
          if (
            casterDeck &&
            typeof casterDeck.draw === "function" &&
            Array.isArray(casterDeck.cards) &&
            casterDeck.cards.length
          ) {
            const gainedCard =
              this._drawPreferredFromDeck(casterDeck, card) ||
              casterDeck.draw();
            if (gainedCard) {
              // 通过统一的抽牌入口处理：增加蛇身长度、重算血量与速度等
              this._handleCardEffect(caster, gainedCard);
            }
          }
          // 直接奖励的牌不再参与进度累积
        } else {
          // 累计进度：牌点数 × 系数，为下次抽牌做贡献
          this._updateShieldProgressForSnake(caster, card);
        }
      }
    }

    // 若本次舍牌发生在顺子跑圈结算中，记录标记用于延迟抽牌界面的展示
    if (blocked > 0 && this._isStraightContext && this.currentStraightSkill) {
      this.currentStraightSkill.hadDiscardTips = true;
    }

    const finalDamage = Math.max(0, amount - blocked);
    return {
      finalDamage,
      blocked,
      discardedCount: toDiscard.length,
    };
  }

  // 根据舍弃的牌更新当前蛇的抗伤进度，并在达到阈值时从自身牌库额外抽牌
  _updateShieldProgressForSnake(snake, card) {
    if (!snake || !card) return;

    const cardValue = getCardValue(card.rank);
    if (!cardValue || cardValue <= 0) return;

    const gain = cardValue * SHIELD_PROGRESS_COEFF;
    snake.shieldProgress = (snake.shieldProgress || 0) + gain;

    // 每次数值变化后，刷新一次 UI 显示进度（将 0~totalPlayCount 线性映射到 0~100%）
    this._updateShieldUiState();

    // 出牌次数为 0 时不触发抽牌，避免在未出牌的情况下通过环境伤害白嫖牌
    if (!this.totalPlayCount || this.totalPlayCount <= 0) {
      return;
    }

    if (snake.shieldProgress >= this.totalPlayCount) {
      const snakeDeck = snake.isMain ? this.playerDeck : this.aiDeck;
      if (
        snakeDeck &&
        typeof snakeDeck.draw === "function" &&
        Array.isArray(snakeDeck.cards) &&
        snakeDeck.cards.length
      ) {
        const drawnCard = snakeDeck.draw();
        if (drawnCard) {
          snake.hand.push(drawnCard);
          snake.cards.push(drawnCard);
          this._growSnakeBySegments(snake, 1);
          // 抽到的牌可能影响血量与速度，立即重算一次
          this._recalculateDerivedStatsForSnake(snake);
        }
      }

      // 达到阈值后清空进度，重新累计
      snake.shieldProgress = 0;
      // 抽牌后进度归零，再刷新一次 UI，避免进度条残留
      this._updateShieldUiState();
    }
  }

  // 根据当前 totalPlayCount 把每条蛇的 shieldProgress 转成 0~100 的 UI 百分比
  // 进度条语义：施法者因触发他人抗伤舍牌而累积的“奖励进度”，所以只在进度 > 0 时才会有可见变化。
  _updateShieldUiState() {
    if (!this.snakes || !this.snakes.length) return;

    const total = this.totalPlayCount && this.totalPlayCount > 0 ? this.totalPlayCount : 0;

    for (const snake of this.snakes) {
      const raw = typeof snake.shieldProgress === "number" ? snake.shieldProgress : 0;
      let percent = 0;
      let text = "0";

      if (total > 0 && raw > 0) {
        const ratio = raw / total;
        percent = Math.max(0, Math.min(100, ratio * 100));
        text = `${raw.toFixed(2)} / ${total}`;
      } else {
        percent = 0;
        text = "0 / " + (total > 0 ? total : 0);
      }

      snake.shieldUiPercent = percent;
      snake.shieldUiText = text;
    }
  }

  // 更新扣血飘字动画
  _updateDamageTexts(delta) {
    if (!this.damageTexts || !this.damageTexts.length) return;
    const remain = [];
    for (const dt of this.damageTexts) {
      dt.elapsedMs += delta;
      if (dt.elapsedMs < dt.durationMs) {
        remain.push(dt);
      }
    }
    this.damageTexts = remain;
  }

  // 出牌动作队列：按时间顺序依次结算单张、对子、顺子、飞机、炸弹
  _processPlayActionQueue(delta) {
    if (!Array.isArray(this.playActionQueue) || !this.playActionQueue.length) {
      return;
    }

    // 队列中可能存在 queued / executing / resolved 等状态，这里只处理队头第一个未结算的动作
    const nextIndex = this.playActionQueue.findIndex(
      (act) => act && act.status !== "resolved"
    );
    if (nextIndex === -1) return;

    const action = this.playActionQueue[nextIndex];
    if (!action || action.status === "resolved") return;

    // executing 状态表示动作已经启动（可能是跨多帧技能），等待技能 complete/finish 时回调 resolve
    if (action.status !== "queued") return;

    action.status = "executing";
    this.executingPlayActionId = action.id;

    const result = this.playActionProcessor.process(action);

    // 策略分发保证牌型处理逻辑解耦：
    // - done：本帧完成结算，直接 resolved
    // - pending：跨多帧技能，保持 executing，等待技能 complete/finish 时 resolve
    if (result === "pending") {
      return;
    }

    action.status = "resolved";
    if (this.executingPlayActionId === action.id) {
      this.executingPlayActionId = null;
    }
  }

  /**
   * 将指定出牌动作标记为 resolved（用于跨多帧技能：顺子/飞机/炸弹）。
   *
   * @param {string} actionId
   */
  _resolvePlayActionById(actionId) {
    if (!actionId || !Array.isArray(this.playActionQueue)) return;
    const action = this.playActionQueue.find((a) => a && a.id === actionId);
    if (!action || action.status === "resolved") return;

    action.status = "resolved";

    if (this.executingPlayActionId === actionId) {
      this.executingPlayActionId = null;
    }
  }

  // 对子范围攻击光圈在收缩结束时结算一次性伤害
  _applyBurstZoneDamage(zone) {
    if (!zone || !this.snakes || !this.snakes.length) return;
    const damage = zone.damage || 0;
    if (damage <= 0) return;

    for (const snake of this.snakes) {
      if (!snake.alive) continue;
      if (snake.id === zone.ownerId) continue; // 自己的光圈不伤害自己
      const head = snake.head();
      if (!head) continue;
      if (this._isPointInsidePoisonZone(head.x, head.y, zone)) {
        const casterSnake = this.snakes.find((s) => s.id === zone.ownerId && s.alive) || null;
        this._applyDamageToSnake(snake, damage, casterSnake);
      }
    }
  }

  _isPointInsidePoisonZone(x, y, zone) {
    const dx = x - zone.center.x;
    const dy = y - zone.center.y;
    const manhattan = Math.abs(dx) + Math.abs(dy);
    const radius =
      zone.currentRadius != null ? zone.currentRadius : zone.radius || 0;
    return manhattan <= radius;
  }

  _removePoisonZonesByAppleId(appleId) {
    if (!this.poisonZones || !this.poisonZones.length) return;
    this.poisonZones = this.poisonZones.filter(
      (zone) => zone.centerAppleId !== appleId
    );
  }

  _onSnakeEatsApple(snake, apple) {
    if (!apple) return;

    if (apple.kind === "special") {
      this._onSnakeEatsSpecialApple(snake, apple);
    } else {
      this._onSnakeEatsNormalApple(snake);
    }

    if (!this.gameOver) {
      // 普通吃苹果音效
      this.audio.playEat();
    }
  }

  _onSnakeEatsNormalApple(snake) {
    // 抽牌前先根据当前总速度判断是否还能抽牌
    const totalSpeedBeforeDraw = this._getTotalSpeed(snake);
    if (totalSpeedBeforeDraw > 1) {
      const deck = snake.isMain ? this.playerDeck : this.aiDeck;
      if (!deck || typeof deck.draw !== "function") return;

      // 若该玩家存在欠牌记录，则本次抽到的第一张牌优先偿还给对应的施法者
      if (Array.isArray(snake.pendingOwedTo) && snake.pendingOwedTo.length > 0) {
        const casterId = snake.pendingOwedTo.shift();
        const caster = this.snakes.find(
          (s) => s.id === casterId && s.alive
        );

        // 从受击者自身的牌库中抽出一张牌，作为"本该获得"的牌
        const sourceCard = deck.draw();
        // 牌库抽空则本次既无法为受击者补牌，也无法为施法者偿还欠牌
        if (!sourceCard || !caster) {
          return;
        }

        const casterDeck = caster.isMain ? this.playerDeck : this.aiDeck;
        let gainedCard = null;
        if (
          casterDeck &&
          typeof casterDeck.draw === "function" &&
          Array.isArray(casterDeck.cards) &&
          casterDeck.cards.length
        ) {
          // 按“首选完全相同，其次同点数”的规则，从施法者牌库中抽牌；找不到则随机一张
          gainedCard =
            this._drawPreferredFromDeck(casterDeck, sourceCard) ||
            casterDeck.draw();
        }

        if (gainedCard) {
          this._handleCardEffect(caster, gainedCard);
        }
        return;
      }

      const card = deck.draw();
      // 牌库抽空或获取失败时，不再抽牌
      if (!card) return;
      this._handleCardEffect(snake, card);
    }
  }

  _onSnakeEatsSpecialApple(snake, apple) {
    // 特殊苹果：50% 真苹果（照常抽牌），50% 假苹果（爆炸扣血）
    if (apple.isReal) {
      this._onSnakeEatsNormalApple(snake);
      return;
    }

    // 假苹果：按照出牌时那张牌的点数扣血
    const card = apple.sourceCard;
    const value = card ? getCardValue(card.rank) : 0;
    const damage = value > 0 ? value : 5;
    // 假苹果的伤害来源视为投放该苹果的出牌者
    const casterSnake = this.snakes.find((s) => s.id === apple.ownerId && s.alive) || null;
    this._applyDamageToSnake(snake, damage, casterSnake);

    // 简单爆炸效果：复用游戏结束音效提示
    this.audio.playGameOver();
  }

  _handleCardEffect(snake, card) {
    if (!card) return;

    // 所有抽到的牌都记录下来，用于蛇身与右侧面板展示
    snake.cards.push(card);

    // 所有牌都会先进入当前手牌，后续可用于出牌或触发自动效果
    snake.hand.push(card);

    // 每次获得手牌后，按照点数从小到大排序（3 最小，2 最大），便于玩家一眼看出牌型。
    // 但当【主玩家】已经手动选中了手牌时，为避免“选中的牌被换位/变牌”的体验，
    // 暂停重新排序，仅在当前没有选中任何手牌时才进行排序。
    const canSortHand =
      Array.isArray(snake.hand) &&
      snake.hand.length > 1 &&
      (
        !snake.isMain ||
        !this.ui ||
        typeof this.ui.hasSelectedCards !== "function" ||
        !this.ui.hasSelectedCards()
      );

    if (canSortHand) {
      snake.hand.sort((a, b) => {
        const va = getCardValue(a.rank);
        const vb = getCardValue(b.rank);
        if (va !== vb) return va - vb;
        // 同点数时，可按花色做一个稳定排序，保证展示一致性
        const suitOrder = { "♣": 0, "♦": 1, "♥": 2, "♠": 3 };
        const sa = suitOrder[a.suit] ?? 0;
        const sb = suitOrder[b.suit] ?? 0;
        return sa - sb;
      });
    }

    // 视觉效果：抽牌时，蛇身增加一格（在尾部复制一段）
    this._growSnakeBySegments(snake, 1);

    // 记录原始抽牌惩罚（每抽一张牌 +1），不直接作用于速度，具体惩罚在重算时处理
    snake.rawDrawPenalty = (snake.rawDrawPenalty ?? 0) + 1;

    // 若为红桃牌，则按照点数的一半回复血量（回复后血量不会超过新的最大血量）
    let heartHeal = 0;
    if (card.suit === "♥") {
      const value = getCardValue(card.rank);
      heartHeal = Math.floor(value / 2);
    }

    // 统一根据当前手牌重新计算红桃加血、梅花速度牌型与抽牌惩罚
    this._recalculateDerivedStatsForSnake(snake, heartHeal);
  }

  _recalculateDerivedStatsForSnake(snake, heartHeal = 0) {
    this.derivedStatPipeline.run(snake, heartHeal);
  }

  _tryApplyClubCombos(snake) {
    if (!snake || !Array.isArray(snake.hand) || !snake.hand.length) return;

    const hand = snake.hand;
    const clubCards = hand.filter((c) => c.suit === "♣");

    // 没有梅花牌则不会产生任何速度牌型
    if (!clubCards.length) {
      snake.speedBuff = 0;
      snake.activeBuffName = "";
      snake.activeBuffValue = 0;
      return;
    }

    const combos = [];

    // 1）按点数聚合整副手牌，用于对子 / 飞机 / 炸弹
    const byRank = new Map();
    hand.forEach((card, handIndex) => {
      if (!byRank.has(card.rank)) {
        byRank.set(card.rank, []);
      }
      byRank.get(card.rank).push({ card, handIndex });
    });

    for (const [rank, entries] of byRank.entries()) {
      const count = entries.length;
      const clubCount = entries.filter((e) => e.card.suit === "♣").length;
      if (!clubCount) continue; // 没有梅花参与的组合不计入速度牌型

      const hasSpade = entries.some((e) => e.card.suit === "♠");
      const hasHeart = entries.some((e) => e.card.suit === "♥");
      const hasDiamond = entries.some((e) => e.card.suit === "♦");
      const nonClubCount = count - clubCount;
      const value = getCardValue(rank);

      // 炸弹：同点数四张牌，集齐四种花色（♠♥♣♦），天然包含 1 张梅花
      const hasBombSet = hasSpade && hasHeart && hasDiamond && clubCount > 0;
      if (hasBombSet) {
        const sumPoints = value * 4;
        let raw = CLUB_SPEED_PARAMS.BOMB_COEFF * sumPoints;
        let buff =
          raw <= CLUB_SPEED_PARAMS.RAW_TIER1
            ? raw
            : raw <= CLUB_SPEED_PARAMS.RAW_TIER2
            ? Math.ceil(raw * CLUB_SPEED_PARAMS.RAW_MID_DISCOUNT)
            : Math.ceil(raw * CLUB_SPEED_PARAMS.RAW_HIGH_DISCOUNT);
        combos.push({
          type: "炸弹",
          buff,
        });
        continue;
      }

      // 飞机：同点数三张牌，至少包含 1 张梅花
      if (count >= 3) {
        const sumPoints = value * 3;
        let raw = CLUB_SPEED_PARAMS.PLANE_COEFF * sumPoints;
        let buff =
          raw <= CLUB_SPEED_PARAMS.RAW_TIER1
            ? raw
            : raw <= CLUB_SPEED_PARAMS.RAW_TIER2
            ? Math.ceil(raw * CLUB_SPEED_PARAMS.RAW_MID_DISCOUNT)
            : Math.ceil(raw * CLUB_SPEED_PARAMS.RAW_HIGH_DISCOUNT);
        combos.push({
          type: "飞机",
          buff,
        });
        continue;
      }

      // 对子：一张梅花 + 任意一张同点数的其他花色牌
      if (count >= 2 && nonClubCount >= 1) {
        const sumPoints = value * 2;
        let raw = CLUB_SPEED_PARAMS.PAIR_COEFF * sumPoints;
        let buff =
          raw <= CLUB_SPEED_PARAMS.RAW_TIER1
            ? raw
            : raw <= CLUB_SPEED_PARAMS.RAW_TIER2
            ? Math.ceil(raw * CLUB_SPEED_PARAMS.RAW_MID_DISCOUNT)
            : Math.ceil(raw * CLUB_SPEED_PARAMS.RAW_HIGH_DISCOUNT);
        combos.push({
          type: "对子",
          buff,
        });
      }
    }

    // 2）顺子：仅考虑梅花牌的点数连续（长度 ≥ 3），例如 ♣7-♣8-♣9
    if (clubCards.length >= 3) {
      const twoValue = RANK_VALUES["2"];
      const uniqueValues = Array.from(
        new Set(clubCards.map((c) => getCardValue(c.rank)))
      )
      .filter((v) => v !== twoValue && v !== 15) // 过滤掉 2
      .sort((a, b) => a - b);

      let start = 0;
      while (start < uniqueValues.length) {
        let end = start;
        while (
          end + 1 < uniqueValues.length &&
          uniqueValues[end + 1] === uniqueValues[end] + 1
        ) {
          end++;
        }
        const length = end - start + 1;
        if (length >= 3) {
          const seq = uniqueValues.slice(start, end + 1);
          const sumPoints = seq.reduce((sum, v) => sum + v, 0);
          let raw = CLUB_SPEED_PARAMS.STRAIGHT_COEFF * sumPoints;
          let buff =
            raw <= CLUB_SPEED_PARAMS.RAW_TIER1
              ? raw
              : raw <= CLUB_SPEED_PARAMS.RAW_TIER2
              ? Math.ceil(raw * CLUB_SPEED_PARAMS.RAW_MID_DISCOUNT)
              : Math.ceil(raw * CLUB_SPEED_PARAMS.RAW_HIGH_DISCOUNT);
          combos.push({
            type: "顺子",
            buff,
          });
        }
        start = end + 1;
      }
    }

    if (!combos.length) {
      snake.speedBuff = 0;
      snake.activeBuffName = "";
      snake.activeBuffValue = 0;
      return;
    }

    // 选出 buff 数值最大的那个牌型作为当前生效的速度加成
    let bestCombo = combos[0];
    for (const combo of combos) {
      if (combo.buff > bestCombo.buff) {
        bestCombo = combo;
      }
    }

    snake.speedBuff = bestCombo.buff;
    snake.activeBuffName = bestCombo.type;
    snake.activeBuffValue = bestCombo.buff;
  }

  _computeNextDirection(snake) {
    const target = this._findNearestFoodForSnake(snake);
    if (!target) return snake.direction;

    const startHead = snake.head();

    const blocked = new Set();
    for (const other of this.snakes) {
      if (!other.alive) continue;
      for (const seg of other.segments) {
        blocked.add(`${seg.x},${seg.y}`);
      }
    }

    const queue = [];
    const visited = new Set();
    const parent = new Map();

    const startKey = `${startHead.x},${startHead.y}`;
    queue.push(startHead);
    visited.add(startKey);

    while (queue.length) {
      const cur = queue.shift();
      if (cur.x === target.x && cur.y === target.y) {
        break;
      }

      const neighbors = [
        { x: cur.x + 1, y: cur.y },
        { x: cur.x - 1, y: cur.y },
        { x: cur.x, y: cur.y - 1 },
        { x: cur.x, y: cur.y + 1 },
      ];

      for (const n of neighbors) {
        const key = `${n.x},${n.y}`;
        if (
          n.x < 0 ||
          n.x >= this.gridWidth ||
          n.y < 0 ||
          n.y >= this.gridHeight
        ) {
          continue;
        }
        if (blocked.has(key) && !(n.x === target.x && n.y === target.y)) continue;
        if (visited.has(key)) continue;

        visited.add(key);
        parent.set(key, { x: cur.x, y: cur.y });
        queue.push({ x: n.x, y: n.y });
      }
    }

    const targetKey = `${target.x},${target.y}`;
    if (!parent.has(targetKey) && startKey !== targetKey) {
      return this._fallbackDirection(snake);
    }

    let curKey = targetKey;
    let prevKey = targetKey;
    while (parent.has(curKey) && parent.get(curKey) && curKey !== startKey) {
      prevKey = curKey;
      const p = parent.get(curKey);
      curKey = `${p.x},${p.y}`;
    }

    const [nx, ny] = prevKey.split(",").map((v) => parseInt(v, 10));
    const dx = nx - startHead.x;
    const dy = ny - startHead.y;

    if (dx === 1 && dy === 0) return DIRECTIONS.right;
    if (dx === -1 && dy === 0) return DIRECTIONS.left;
    if (dx === 0 && dy === -1) return DIRECTIONS.up;
    if (dx === 0 && dy === 1) return DIRECTIONS.down;

    return snake.direction;
  }

  _fallbackDirection(snake) {
    const head = snake.head();
    const candidates = [
      DIRECTIONS.up,
      DIRECTIONS.right,
      DIRECTIONS.down,
      DIRECTIONS.left,
    ];
    const safe = [];

    const blocked = new Set();
    for (const other of this.snakes) {
      if (!other.alive) continue;
      for (const seg of other.segments) {
        blocked.add(`${seg.x},${seg.y}`);
      }
    }

    for (const dir of candidates) {
      const nx = head.x + dir.x;
      const ny = head.y + dir.y;
      if (
        nx < 0 ||
        nx >= this.gridWidth ||
        ny < 0 ||
        ny >= this.gridHeight
      ) {
        continue;
      }
      const key = `${nx},${ny}`;
      if (blocked.has(key)) continue;
      safe.push(dir);
    }
    if (!safe.length) return snake.direction;
    return safe[Math.floor(Math.random() * safe.length)];
  }

  // 生成地图边界的顺时针路径（用于跑马灯）
  _generateBoundaryPath() {
    return this.straightSkill.generateBoundaryPath();
  }

  // 找到蛇头在边界路径上最近的位置索引
  _findNearestPathIndex(snake, path) {
    return this.straightSkill.findNearestPathIndex(snake, path);
  }

  // 处理顺子技能队列
  _processStraightSkillQueue(delta) {
    this.straightSkill.processQueue(delta);
  }

  // 初始化顺子技能
  _initStraightSkill(skill) {
    this.straightSkill.init(skill);
  }

  // 更新顺子技能
  _updateStraightSkill(skill, delta) {
    this.straightSkill.updateSkill(skill, delta);
  }

  // 显示抽奖界面
  _showLotteryUI(skill) {
    this.straightSkill.showLotteryUI(skill);
  }

  // 玩家在抽奖界面中主动选择/取消选择某张牌
  _onLotteryCardChosen(skill, victimIndex, cardIndex, isSelected) {
    this.straightSkill.onLotteryCardChosen(
      skill,
      victimIndex,
      cardIndex,
      isSelected
    );
  }

  // 玩家点击"确认抽牌"按钮时触发：立即根据当前选择（未选则自动补全）发放牌并结束本次顺子技能
  _onLotteryConfirm(skill) {
    this.straightSkill.onLotteryConfirm(skill);
  }

  // 判断是否所有具有手牌的受害者都已经被选择过牌
  _haveAllSelectableVictimsChosen(skill) {
    return this.straightSkill.haveAllSelectableVictimsChosen(skill);
  }


  // 通用的牌库抽牌规则（所有“进牌”都必须先过一遍各自的牌库）：
  // 1）若牌库中存在与 preferredCard 点数 + 花色完全一致的牌，优先抽取这张；
  // 2）否则，优先寻找同点数但花色不同的牌；
  // 3）若仍然没有合适的牌，则返回 null，由调用方决定是否再执行 deck.draw() 随机抽一张。
  _drawPreferredFromDeck(deck, preferredCard) {
    if (!deck || !preferredCard || !Array.isArray(deck.cards) || !deck.cards.length) {
      return null;
    }
    const targetRank = preferredCard.rank;
    const targetSuit = preferredCard.suit;

    // 完全相同：点数 + 花色
    let idx = deck.cards.findIndex(
      (c) => c.rank === targetRank && c.suit === targetSuit
    );
    if (idx !== -1) {
      const card = deck.cards.splice(idx, 1)[0];
      deck.drawn.push(card);
      return card;
    }

    // 同点数但花色不同
    idx = deck.cards.findIndex(
      (c) => c.rank === targetRank && c.suit !== targetSuit
    );
    if (idx !== -1) {
      const card = deck.cards.splice(idx, 1)[0];
      deck.drawn.push(card);
      return card;
    }

    // 其余情况交由调用方自行决定是否使用 deck.draw() 随机抽牌
    return null;
  }

  // 兼容旧逻辑：从玩家牌库中抽取与指定牌"点数相同但花色不同"的一张牌，仅供主玩家在抽取 AI 手牌时使用
  _drawAlternativeCardForMainFromPlayerDeck(preferredCard) {
    if (!preferredCard || !this.playerDeck || !Array.isArray(this.playerDeck.cards)) {
      return null;
    }
    const deck = this.playerDeck;
    const targetRank = preferredCard.rank;
    const avoidSuit = preferredCard.suit;
    const idx = deck.cards.findIndex(
      c => c.rank === targetRank && c.suit !== avoidSuit
    );
    if (idx === -1) {
      return null;
    }
    const realCard = deck.cards.splice(idx, 1)[0];
    deck.drawn.push(realCard);
    return realCard;
  }

  // 关闭抽奖界面
  _closeLotteryUI(skill) {
    this.straightSkill.closeLotteryUI(skill);
  }

  // 完成顺子技能
  _completeStraightSkill(skill) {
    this.straightSkill.complete(skill);
  }


  /**
   * 渲染一帧。
   *
   * 保守拆分：原先 `_render()` 中的所有 `ctx.*` 调用已迁移到 `SnakeRenderer`。
   * 这里仅做委托，以保证：
   * - 入口与调用点（`_resizeCanvas()` / `_loop()` / `_initGame()`）不变
   * - 绘制顺序与像素表现不变
   */
  _render() {
    if (this.renderer && typeof this.renderer.render === "function") {
      this.renderer.render(this);
    }
  }


  _endGame(completed) {
    this.gameOver = true;
    this.running = false;
    this.audio.playGameOver();
    this.ui.setStatus("游戏结束");
    this.ui.showOverlay(this.mainSnake, completed ? "你赢了！" : "AI玩家获胜");
  }
}

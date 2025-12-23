import { getCardValue, SKILL_TIMING_CONFIG } from "../core/constants.js";

export class GameUI {
  constructor() {
    this.statusEl = document.getElementById("statusText");
    this.restartBtn = document.getElementById("restartBtn");
    this.overlay = document.getElementById("gameOverlay");
    this.overlayTitleEl = this.overlay ? this.overlay.querySelector("h2") : null;
    this.overlayRestartBtn = document.getElementById("overlayRestartBtn");
    this.finalScoreText = document.getElementById("finalScoreText");
    this.difficultyBtns = Array.from(
      document.querySelectorAll(".difficulty-btn")
    );
    this.bgmToggleBtn = document.getElementById("bgmToggleBtn");
    this.playerPanel = document.getElementById("playerPanel");

    // 顶部主玩家状态
    this.mainHpEl = document.getElementById("mainHpValue");
    this.mainSpeedEl = document.getElementById("mainSpeedValue");

    // 底部玩家操作区
    this.playerBoardHpEl = document.getElementById("playerBoardHp");
    this.playerBoardSpeedEl = document.getElementById("playerBoardSpeed");
    this.playerBoardBuffEl = document.getElementById("playerBoardBuff");
    this.playerHandEl = document.getElementById("playerHand");
    this.playerDeckCountEl = document.getElementById("playerDeckCount");
    this.playCardBtn = document.getElementById("playCardBtn");
    // 出牌记录区域容器（统一展示历史与队列）
    this.mainPlayHistoryEl = document.getElementById("unifiedPlayHistory");
    this.aiPlayHistoryEl = document.getElementById("aiPlayHistory");
    // 总出牌次数显示元素
    this.totalPlayCountEl = document.getElementById("totalPlayCountText");
    // GM 顺子按钮
    this.gmStraightBtn = document.getElementById("gmStraightBtn");

    // 历史记录视图模式："history" 或 "queue"
    this.historyViewMode = "history";

    // 选中的手牌索引集合
    this.selectedCardIndices = new Set();

    // 手牌点击事件（事件委托），用于选中/取消选中
    this.onUseCard = null;
    if (this.playerHandEl) {
      this.playerHandEl.addEventListener("click", (event) => {
        const cardEl = event.target.closest("[data-card-index]");
        if (!cardEl) return;
        const indexStr = cardEl.getAttribute("data-card-index");
        const index = Number(indexStr);
        if (Number.isNaN(index)) return;
        
        // 切换选中状态
        this._toggleCardSelection(index, cardEl);
      });
    }
  }

  _toggleCardSelection(index, cardEl) {
    if (this.selectedCardIndices.has(index)) {
      // 取消选中
      this.selectedCardIndices.delete(index);
      cardEl.style.transform = "translateY(0)";
      cardEl.classList.remove("border-amber-400", "shadow-lg", "shadow-amber-400/40");
      cardEl.classList.add("border-slate-600");
    } else {
      // 选中
      this.selectedCardIndices.add(index);
      cardEl.style.transform = "translateY(-30px)";
      cardEl.classList.remove("border-slate-600");
      cardEl.classList.add("border-amber-400", "shadow-lg", "shadow-amber-400/40");
    }
  }

  getSelectedCardIndices() {
    return Array.from(this.selectedCardIndices).sort((a, b) => a - b);
  }

  hasSelectedCards() {
    return this.selectedCardIndices && this.selectedCardIndices.size > 0;
  }

  clearSelectedCards() {
    this.selectedCardIndices.clear();
    // 重置所有手牌的视觉状态
    if (this.playerHandEl) {
      const allCards = this.playerHandEl.querySelectorAll("[data-card-index]");
      allCards.forEach(cardEl => {
        cardEl.style.transform = "translateY(0)";
        cardEl.classList.remove("border-amber-400", "shadow-lg", "shadow-amber-400/40");
        cardEl.classList.add("border-slate-600");
      });
    }
  }

  setUseCardHandler(handler) {
    this.onUseCard = handler;
  }

  updateMainStats(snake, totalSpeed) {
    if (this.mainHpEl) {
      this.mainHpEl.textContent = `${Math.round(snake.hp)} / ${Math.round(
        snake.maxHp
      )}`;
    }
    if (this.mainSpeedEl) {
      this.mainSpeedEl.textContent = totalSpeed.toFixed(1);
    }
  }

  updatePlayerBoard(snake, totalSpeed, deckCount) {
    if (
      !this.playerBoardHpEl ||
      !this.playerBoardSpeedEl ||
      !this.playerHandEl ||
      !this.playerDeckCountEl
    ) {
      return;
    }

    this.playerBoardHpEl.textContent = `${Math.round(
      snake.hp
    )} / ${Math.round(snake.maxHp)}`;
    this.playerBoardSpeedEl.textContent = totalSpeed.toFixed(1);

    // 速度 buff 文案仅在对应元素存在时更新；当前布局已不再展示速度影响效果
    if (this.playerBoardBuffEl) {
      if (snake.activeBuffValue && snake.activeBuffValue > 0) {
        const label = snake.activeBuffName || "速度加成";
        this.playerBoardBuffEl.textContent = `${label} +${snake.activeBuffValue.toFixed(
          1
        )}`;
      } else {
        this.playerBoardBuffEl.textContent = "无";
      }
    }

    this.playerDeckCountEl.textContent = String(deckCount ?? 0);

    // 渲染手牌（不含已自动使用的红心与已被消耗掉的梅花组合）
    // 注意：只在手牌数量变化时才重新渲染，否则保持现有DOM以维持选中状态
    const currentHandSize = this.playerHandEl.querySelectorAll("[data-card-index]").length;
    const needsFullRender = currentHandSize !== snake.hand.length;
    
    // 当玩家的手牌超过 8 张时，自动换行，自适应布局
    if (this.playerHandEl) {
      if (snake.hand.length > 8) {
        this.playerHandEl.classList.add("flex-wrap");
        this.playerHandEl.classList.remove("overflow-x-auto");
      } else {
        this.playerHandEl.classList.remove("flex-wrap");
        this.playerHandEl.classList.add("overflow-x-auto");
      }
    }
    
    if (!snake.hand.length) {
      this.playerHandEl.innerHTML = "";
      const empty = document.createElement("div");
      empty.className =
        "flex-1 text-[11px] text-slate-500 flex items-center justify-center min-h-[48px]";
      empty.textContent = "当前没有可操作的手牌";
      this.playerHandEl.appendChild(empty);
      // 清空选中状态
      this.selectedCardIndices.clear();
      return;
    }

    if (needsFullRender) {
      // 手牌数量变化时才完全重新渲染
      this.playerHandEl.innerHTML = "";
      
      snake.hand.forEach((card, index) => {
        const isRed = card.suit === "♥" || card.suit === "♦";
        const cardEl = document.createElement("div");
        
        // 检查是否被选中
        const isSelected = this.selectedCardIndices.has(index);
        
        cardEl.className =
          "relative flex-shrink-0 w-14 h-20 rounded-xl border bg-slate-900/90 shadow-md shadow-slate-900/60 flex flex-col justify-between px-2 py-1 cursor-pointer hover:border-amber-400 hover:shadow-lg hover:shadow-amber-400/40 transition";
        
        // 根据选中状态设置样式
        if (isSelected) {
          cardEl.classList.add("border-amber-400", "shadow-lg", "shadow-amber-400/40");
          cardEl.style.transform = "translateY(-30px)";
        } else {
          cardEl.classList.add("border-slate-600");
        }
        
        cardEl.setAttribute("data-card-index", String(index));
        cardEl.title = "点击选择/取消选择这张牌";
        const topRow = document.createElement("div");
        topRow.className = "flex items-center justify-between text-[11px]";
        const rankSpan = document.createElement("span");
        rankSpan.textContent = card.rank;
        rankSpan.className = isRed
          ? "text-rose-300 font-semibold"
          : "text-slate-100 font-semibold";
        const suitSpan = document.createElement("span");
        suitSpan.textContent = card.suit;
        suitSpan.className = isRed ? "text-rose-400" : "text-slate-300";
        topRow.appendChild(rankSpan);
        topRow.appendChild(suitSpan);

        const center = document.createElement("div");
        center.className =
          "flex-1 flex items-center justify-center text-xl";
        const centerSuit = document.createElement("span");
        centerSuit.textContent = card.suit;
        centerSuit.className = isRed ? "text-rose-400" : "text-slate-200";
        center.appendChild(centerSuit);

        const indexTag = document.createElement("div");
        indexTag.className =
          "absolute -right-1 -bottom-1 inline-flex items-center justify-center rounded-full bg-slate-700 text-[10px] px-1.5 py-0.5 text-slate-100";
        indexTag.textContent = `#${index + 1}`;

        cardEl.appendChild(topRow);
        cardEl.appendChild(center);
        cardEl.appendChild(indexTag);
        this.playerHandEl.appendChild(cardEl);
      });
    }
  }

  updatePlayers(snakes) {
    if (!this.playerPanel) return;
    this.playerPanel.innerHTML = "";
    const sorted = [...snakes].sort((a, b) => {
      if (a.alive && !b.alive) return -1;
      if (!a.alive && b.alive) return 1;
      // 存活状态相同时，按血量从高到低排序
      return (b.hp ?? 0) - (a.hp ?? 0);
    });

    sorted.forEach((snake, index) => {
      const item = document.createElement("div");
      item.className =
        "flex items-start gap-2 rounded-xl bg-slate-800/80 border border-slate-600 px-2 py-1.5";

      const badge = document.createElement("div");
      badge.className =
        "mt-0.5 inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-semibold";
      badge.style.backgroundColor = snake.color.body;
      badge.style.color = "#020617";
      badge.textContent = snake.isMain ? "主" : `${index + 1}`;

      const right = document.createElement("div");
      right.className = "flex-1 min-w-0";

      const header = document.createElement("div");
      header.className = "flex items-center justify-between text-[11px]";

      const nameSpan = document.createElement("span");
      nameSpan.className = "font-semibold text-slate-100";
      nameSpan.textContent = snake.isMain ? "主玩家" : `AI 玩家 ${index}`;

      const statusSpan = document.createElement("span");
      statusSpan.className = snake.alive
        ? "text-emerald-300"
        : "text-slate-500";
      statusSpan.textContent = snake.alive ? "存活" : "已淘汰";

      header.appendChild(nameSpan);
      header.appendChild(statusSpan);

      const statsRow = document.createElement("div");
      statsRow.className = "mt-0.5 flex items-center justify-between";

      const hpText = document.createElement("span");
      hpText.className = "text-[11px] text-slate-300";
      hpText.textContent = `血量：${Math.round(
        snake.hp
      )} / ${Math.round(snake.maxHp)}`;

      const speedText = document.createElement("span");
      speedText.className = "text-[11px] text-slate-400";
      const displaySpeed =
        typeof snake.displaySpeed === "number"
          ? snake.displaySpeed.toFixed(1)
          : "-";
      speedText.textContent = `速度：${displaySpeed}`;

      statsRow.appendChild(hpText);
      statsRow.appendChild(speedText);

      // 添加抗伤舍牌进度条
      const progressRow = document.createElement("div");
      progressRow.className = "mt-1 flex items-center gap-1";
      
      const progressLabel = document.createElement("span");
      progressLabel.className = "text-[10px] text-slate-400";
      progressLabel.textContent = "进度:";
      
      const progressBar = document.createElement("div");
      progressBar.className = "flex-1 h-1.5 bg-slate-700 rounded-full overflow-hidden";
      
      const progressFill = document.createElement("div");
      progressFill.className = "h-full bg-emerald-400 transition-all duration-300";
      
      // UI 进度条按“当前进度 / 总出牌次数”归一化为 0~100%，避免 SHIELD_PROGRESS_COEFF 很小时看不到变化
      const rawPercent =
        typeof snake.shieldUiPercent === "number"
          ? snake.shieldUiPercent
          : (snake.shieldProgress || 0);
      const safePercent = Math.max(0, Math.min(100, rawPercent));
      progressFill.style.width = `${safePercent}%`;
      
      const progressText = document.createElement("span");
      progressText.className = "text-[10px] text-slate-400";
      const text =
        typeof snake.shieldUiText === "string"
          ? snake.shieldUiText
          : (snake.shieldProgress || 0).toFixed(2);
      progressText.textContent = text;
      
      progressBar.appendChild(progressFill);
      progressRow.appendChild(progressLabel);
      progressRow.appendChild(progressBar);
      progressRow.appendChild(progressText);

      const cardsWrap = document.createElement("div");
      cardsWrap.className = "mt-1 flex flex-wrap gap-1";
      if (!snake.cards.length) {
        const empty = document.createElement("span");
        empty.className = "text-[10px] text-slate-500";
        empty.textContent = "暂未抽到牌";
        cardsWrap.appendChild(empty);
      } else {
        snake.cards.slice(-8).forEach((card) => {
          const isRed = card.suit === "♥" || card.suit === "♦";
          const cardEl = document.createElement("span");
          cardEl.className =
            "inline-flex items-center justify-center rounded border bg-slate-900/90 px-1.5 py-0.5 text-[10px]";
          cardEl.classList.add("border-slate-500");
          cardEl.style.color = isRed ? "#fb7185" : "#e5e7eb";
          cardEl.textContent = `${card.rank}${card.suit}`;
          cardsWrap.appendChild(cardEl);
        });
      }

      right.appendChild(header);
      right.appendChild(statsRow);
      right.appendChild(progressRow);
      right.appendChild(cardsWrap);

      item.appendChild(badge);
      item.appendChild(right);

      this.playerPanel.appendChild(item);
    });
  }

  // 更新总出牌次数显示
  updateTotalPlayCount(count) {
    if (this.totalPlayCountEl) {
      this.totalPlayCountEl.textContent = `总出牌次数：${count}`;
    }
  }

  // 更新出牌历史/队列视图：统一在一个列表中展示，支持“历史记录 / 动作队列”切换
  // historyViewMode: "history" | "queue"
  updatePlayHistory(mainHistory, aiHistory, queueActions = [], historyViewMode = "history") {
    const container = this.mainPlayHistoryEl;
    if (!container) return;
    container.innerHTML = "";

    const tabsBar = document.createElement("div");
    tabsBar.className = "flex items-center justify-between mb-1";

    const leftTabs = document.createElement("div");
    leftTabs.className = "inline-flex items-center gap-1 rounded-full bg-slate-900/80 p-0.5 border border-slate-700";

    const historyTab = document.createElement("button");
    historyTab.type = "button";
    historyTab.textContent = "出牌历史";
    historyTab.className =
      "px-2 py-0.5 text-[11px] rounded-full transition" +
      (historyViewMode === "history"
        ? " bg-amber-400 text-slate-900 font-semibold shadow shadow-amber-400/40"
        : " bg-transparent text-slate-300 hover:text-amber-200");

    const queueTab = document.createElement("button");
    queueTab.type = "button";
    queueTab.textContent = "出牌队列";
    queueTab.className =
      "px-2 py-0.5 text-[11px] rounded-full transition" +
      (historyViewMode === "queue"
        ? " bg-amber-400 text-slate-900 font-semibold shadow shadow-amber-400/40"
        : " bg-transparent text-slate-300 hover:text-amber-200");

    // 绑定标签页切换事件
    historyTab.addEventListener("click", () => {
      if (this.historyViewMode !== "history") {
        this.historyViewMode = "history";
        // 重新渲染
        this.updatePlayHistory(mainHistory, aiHistory, queueActions, "history");
      }
    });

    queueTab.addEventListener("click", () => {
      if (this.historyViewMode !== "queue") {
        this.historyViewMode = "queue";
        // 重新渲染
        this.updatePlayHistory(mainHistory, aiHistory, queueActions, "queue");
      }
    });

    leftTabs.appendChild(historyTab);
    leftTabs.appendChild(queueTab);

    const rightHint = document.createElement("span");
    rightHint.className = "text-[10px] text-slate-500";
    rightHint.textContent =
      historyViewMode === "queue"
        ? "按入队时间从新到旧展示待结算与已结算的动作"
        : "展示最近 10 条出牌记录，最新的在最上方";

    tabsBar.appendChild(leftTabs);
    tabsBar.appendChild(rightHint);

    container.appendChild(tabsBar);

    const listWrapper = document.createElement("div");
    listWrapper.className = "mt-1 space-y-1";

    const renderEmpty = (text) => {
      const empty = document.createElement("p");
      empty.className = "text-[11px] text-slate-500";
      empty.textContent = text;
      listWrapper.appendChild(empty);
    };

    if (historyViewMode === "queue") {
      const list = Array.isArray(queueActions) ? queueActions.slice() : [];
      if (!list.length) {
        renderEmpty("当前没有任何排队中的出牌动作");
      } else {
        // 队列按创建时间从新到旧显示
        list.sort((a, b) => {
          const ta = typeof a.createdAt === "number" ? a.createdAt : 0;
          const tb = typeof b.createdAt === "number" ? b.createdAt : 0;
          return tb - ta;
        });

        list.forEach((entry) => {
          const row = document.createElement("div");
          row.className = "flex flex-col gap-0.5 text-[11px] rounded-xl bg-slate-950/70 border border-slate-700 px-2 py-1.5";

          const header = document.createElement("div");
          header.className = "flex items-center justify-between gap-2";

          const left = document.createElement("div");
          left.className = "flex items-center gap-1.5";

          const name = document.createElement("span");
          name.className = "flex-shrink-0 text-slate-200 font-medium";
          const playerName = entry.playerName || (entry.isMain ? "主玩家" : "AI 玩家");
          name.textContent = playerName;

          const typeLabel = document.createElement("span");
          typeLabel.className = "inline-flex items-center justify-center rounded-full bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300";
          const typeText =
            entry.playType === "single"
              ? "单张"
              : entry.playType === "pair"
              ? "对子"
              : entry.playType === "straight"
              ? "顺子"
              : entry.playType === "triple"
              ? "飞机"
              : entry.playType === "bomb"
              ? "炸弹"
              : "其他";
          typeLabel.textContent = typeText;

          const statusPill = document.createElement("span");
          statusPill.className = "inline-flex items-center justify-center rounded-full px-1.5 py-0.5 text-[10px]";
          const status = entry.status || "queued";
          if (status === "queued") {
            statusPill.classList.add("bg-slate-800", "text-amber-300");
            statusPill.textContent = "待结算";
          } else if (status === "executing") {
            statusPill.classList.add("bg-sky-500/20", "text-sky-300");
            statusPill.textContent = "结算中";
          } else {
            statusPill.classList.add("bg-emerald-500/20", "text-emerald-300");
            statusPill.textContent = "已结算";
          }

          left.appendChild(name);
          left.appendChild(typeLabel);
          left.appendChild(statusPill);

          const right = document.createElement("span");
          right.className = "text-[10px] text-slate-500";
          if (typeof entry.createdAt === "number") {
            const d = new Date(entry.createdAt);
            const hh = `${d.getHours()}`.padStart(2, "0");
            const mm = `${d.getMinutes()}`.padStart(2, "0");
            const ss = `${d.getSeconds()}`.padStart(2, "0");
            right.textContent = `${hh}:${mm}:${ss}`;
          }

          header.appendChild(left);
          header.appendChild(right);
          row.appendChild(header);

          const playRow = document.createElement("div");
          playRow.className = "flex items-start gap-1.5 text-[10px] text-slate-400";
          const playLabel = document.createElement("span");
          playLabel.className = "flex-shrink-0";
          playLabel.textContent = "本次出：";
          const playWrap = document.createElement("div");
          playWrap.className = "flex flex-wrap gap-1";
          const cards = Array.isArray(entry.cards) ? entry.cards : [];
          if (!cards.length) {
            const empty = document.createElement("span");
            empty.className = "text-slate-600";
            empty.textContent = "无";
            playWrap.appendChild(empty);
          } else {
            cards.forEach((c) => {
              if (!c) return;
              const cardEl = document.createElement("span");
              cardEl.className =
                "inline-flex items-center justify-center rounded border border-amber-400/80 bg-slate-900/80 px-1 py-0.5 text-[10px] text-amber-200";
              const rankText = c.rank || "";
              const suitText = c.suit || "";
              cardEl.textContent = `${rankText}${suitText}`;
              playWrap.appendChild(cardEl);
            });
          }
          playRow.appendChild(playLabel);
          playRow.appendChild(playWrap);
          row.appendChild(playRow);

          listWrapper.appendChild(row);
        });
      }
    } else {
      // 历史视图：合并主玩家与 AI 历史，按时间从新到旧展示最近 10 条
      const list = [];
      if (Array.isArray(mainHistory)) list.push(...mainHistory);
      if (Array.isArray(aiHistory)) list.push(...aiHistory);

      if (!list.length) {
        renderEmpty("暂无出牌记录");
      } else {
        list.sort((a, b) => {
          const ta = typeof a.timestamp === "number" ? a.timestamp : 0;
          const tb = typeof b.timestamp === "number" ? b.timestamp : 0;
          return tb - ta;
        });

        const recent = list.slice(0, 10);

        recent.forEach((entry) => {
          const row = document.createElement("div");
          row.className = "flex flex-col gap-0.5 text-[11px] rounded-xl bg-slate-950/70 border border-slate-700 px-2 py-1.5";

          const header = document.createElement("div");
          header.className = "flex items-center justify-between gap-2";

          const left = document.createElement("div");
          left.className = "flex items-center gap-1.5";

          const name = document.createElement("span");
          name.className = "flex-shrink-0 text-slate-200 font-medium";
          const playerName = entry.playerName || (entry.isMain ? "主玩家" : "AI 玩家");
          name.textContent = playerName;

          const typeLabel = document.createElement("span");
          typeLabel.className = "inline-flex items-center justify-center rounded-full bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300";
          const typeText =
            entry.type === "single"
              ? "单张"
              : entry.type === "pair"
              ? "对子"
              : entry.type === "straight"
              ? "顺子"
              : entry.type === "triple"
              ? "飞机"
              : entry.type === "bomb"
              ? "炸弹"
              : "其他";
          typeLabel.textContent = typeText;

          left.appendChild(name);
          left.appendChild(typeLabel);

          const right = document.createElement("span");
          right.className = "text-[10px] text-slate-500";
          if (typeof entry.timestamp === "number") {
            const d = new Date(entry.timestamp);
            const hh = `${d.getHours()}`.padStart(2, "0");
            const mm = `${d.getMinutes()}`.padStart(2, "0");
            const ss = `${d.getSeconds()}`.padStart(2, "0");
            right.textContent = `${hh}:${mm}:${ss}`;
          }

          header.appendChild(left);
          header.appendChild(right);
          row.appendChild(header);

          const beforeRow = document.createElement("div");
          beforeRow.className = "flex items-start gap-1.5 text-[10px] text-slate-400";
          const beforeLabel = document.createElement("span");
          beforeLabel.className = "flex-shrink-0";
          beforeLabel.textContent = "出牌前：";
          const beforeWrap = document.createElement("div");
          beforeWrap.className = "flex flex-wrap gap-1";
          const beforeCards = Array.isArray(entry.beforeHand) ? entry.beforeHand : [];
          if (!beforeCards.length) {
            const empty = document.createElement("span");
            empty.className = "text-slate-600";
            empty.textContent = "无";
            beforeWrap.appendChild(empty);
          } else {
            beforeCards.forEach((c) => {
              if (!c) return;
              const cardEl = document.createElement("span");
              cardEl.className =
                "inline-flex items-center justify-center rounded border border-slate-600 bg-slate-900/80 px-1 py-0.5 text-[10px] text-slate-100";
              const rankText = c.rank || "";
              const suitText = c.suit || "";
              cardEl.textContent = `${rankText}${suitText}`;
              beforeWrap.appendChild(cardEl);
            });
          }
          beforeRow.appendChild(beforeLabel);
          beforeRow.appendChild(beforeWrap);
          row.appendChild(beforeRow);

          const playRow = document.createElement("div");
          playRow.className = "flex items-start gap-1.5 text-[10px] text-slate-400";
          const playLabel = document.createElement("span");
          playLabel.className = "flex-shrink-0";
          playLabel.textContent = "本次出：";
          const playWrap = document.createElement("div");
          playWrap.className = "flex flex-wrap gap-1";
          const cards = Array.isArray(entry.cards) ? entry.cards : [];
          if (!cards.length) {
            const empty = document.createElement("span");
            empty.className = "text-slate-600";
            empty.textContent = "无";
            playWrap.appendChild(empty);
          } else {
            cards.forEach((c) => {
              if (!c) return;
              const cardEl = document.createElement("span");
              cardEl.className =
                "inline-flex items-center justify-center rounded border border-amber-400/80 bg-slate-900/80 px-1 py-0.5 text-[10px] text-amber-200";
              const rankText = c.rank || "";
              const suitText = c.suit || "";
              cardEl.textContent = `${rankText}${suitText}`;
              playWrap.appendChild(cardEl);
            });
          }
          playRow.appendChild(playLabel);
          playRow.appendChild(playWrap);
          row.appendChild(playRow);

          const afterRow = document.createElement("div");
          afterRow.className = "flex items-start gap-1.5 text-[10px] text-slate-400";
          const afterLabel = document.createElement("span");
          afterLabel.className = "flex-shrink-0";
          afterLabel.textContent = "出牌后：";
          const afterWrap = document.createElement("div");
          afterWrap.className = "flex flex-wrap gap-1";
          const afterCards = Array.isArray(entry.afterHand) ? entry.afterHand : [];
          if (!afterCards.length) {
            const empty = document.createElement("span");
            empty.className = "text-slate-600";
            empty.textContent = "无";
            afterWrap.appendChild(empty);
          } else {
            afterCards.forEach((c) => {
              if (!c) return;
              const cardEl = document.createElement("span");
              cardEl.className =
                "inline-flex items-center justify-center rounded border border-slate-600 bg-slate-900/80 px-1 py-0.5 text-[10px] text-slate-100";
              const rankText = c.rank || "";
              const suitText = c.suit || "";
              cardEl.textContent = `${rankText}${suitText}`;
              afterWrap.appendChild(cardEl);
            });
          }
          afterRow.appendChild(afterLabel);
          afterRow.appendChild(afterWrap);
          row.appendChild(afterRow);

          listWrapper.appendChild(row);
        });
      }
    }

    container.appendChild(listWrapper);
  }

  setStatus(text) {
    this.statusEl.textContent = text;
  }

  showOverlay(mainSnake, titleText) {
    if (this.overlayTitleEl) {
      this.overlayTitleEl.textContent = titleText || "游戏结束";
    }

    if (mainSnake && this.finalScoreText) {
      const displaySpeed =
        typeof mainSnake.displaySpeed === "number"
          ? mainSnake.displaySpeed.toFixed(1)
          : "-";
      this.finalScoreText.textContent = `主玩家血量：${Math.round(
        mainSnake.hp
      )} / ${Math.round(
        mainSnake.maxHp
      )} · 总速度：${displaySpeed}`;
    }
    this.overlay.classList.remove("pointer-events-none");
    this.overlay.style.opacity = "1";
  }

  hideOverlay() {
    this.overlay.classList.add("pointer-events-none");
    this.overlay.style.opacity = "0";
  }

  highlightDifficulty(level) {
    this.difficultyBtns.forEach((btn) => {
      const lv = btn.getAttribute("data-difficulty");
      if (lv === level) {
        btn.className =
          "difficulty-btn px-2 py-1.5 text-xs rounded-full border border-emerald-500 bg-emerald-500 text-white font-semibold shadow shadow-emerald-500/40";
      } else {
        btn.className =
          "difficulty-btn px-2 py-1.5 text-xs rounded-full border border-slate-600 bg-white/60 text-slate-700 font-medium hover:border-emerald-400 transition";
      }
    });
  }

  // 显示抽奖界面
  showLotteryUI(skill, onSelectCard, onConfirmSelection) {
    // 创建抽奖界面覆盖层
    let lotteryOverlay = document.getElementById("lotteryOverlay");

    if (!lotteryOverlay) {
      lotteryOverlay = document.createElement("div");
      lotteryOverlay.id = "lotteryOverlay";
      lotteryOverlay.className =
        "fixed inset-0 flex items-center justify-center bg-slate-900/90 backdrop-blur-sm z-50";
      document.body.appendChild(lotteryOverlay);
    } else {
      // 之前 hide 过会留下 display:none 的内联样式，这里需要恢复显示
      if (lotteryOverlay.countdownInterval) {
        clearInterval(lotteryOverlay.countdownInterval);
      }
      lotteryOverlay.style.display = "";
      lotteryOverlay.innerHTML = "";
    }


    // 创建抽奖内容
    const content = document.createElement("div");
    content.className =
      "bg-slate-800 border-2 border-amber-400 rounded-3xl p-6 max-w-3xl w-full mx-4 shadow-2xl shadow-amber-400/40";

    // 标题
    const title = document.createElement("h2");
    title.className =
      "text-2xl font-black text-amber-300 mb-4 text-center flex items-center justify-center gap-2";
    title.innerHTML = `<span class="text-3xl">🎴</span> ${skill.casterName}的顺子技能 <span class="text-3xl">🎴</span>`;

    // 若为主玩家打出的顺子，则在顶部单独展示发起者当前手牌，避免被抽牌界面遮挡
    if (skill.casterIsMain && Array.isArray(skill.casterHandForUi)) {
      const casterHandBlock = document.createElement("div");
      casterHandBlock.className =
        "mb-3 rounded-2xl bg-slate-900/90 border border-slate-600 px-3 py-2";

      const casterLabelRow = document.createElement("div");
      casterLabelRow.className = "flex items-center justify-between mb-1";

      const casterTitle = document.createElement("span");
      casterTitle.className = "text-xs font-semibold text-slate-200 flex items-center gap-1";
      casterTitle.innerHTML =
        '<span class="inline-flex h-5 w-5 items-center justify-center rounded-full bg-amber-400 text-slate-900 text-[11px]">我</span>' +
        '<span>当前手牌</span>';

      const casterHint = document.createElement("span");
      casterHint.className = "text-[11px] text-slate-400";
      casterHint.textContent = "本回合抽牌仅影响下方其他玩家，不会改变你的现有手牌";

      casterLabelRow.appendChild(casterTitle);
      casterLabelRow.appendChild(casterHint);

      const casterHandRow = document.createElement("div");
      casterHandRow.className = "flex flex-wrap gap-1 mt-1";

      if (!skill.casterHandForUi.length) {
        const empty = document.createElement("span");
        empty.className = "text-[10px] text-slate-500";
        empty.textContent = "当前没有手牌";
        casterHandRow.appendChild(empty);
      } else {
        skill.casterHandForUi.forEach(card => {
          const isRed = card.suit === "♥" || card.suit === "♦";
          const cardEl = document.createElement("span");
          cardEl.className =
            "inline-flex items-center justify-center rounded border bg-slate-900/90 px-1.5 py-0.5 text-[10px]";
          cardEl.classList.add("border-slate-500");
          cardEl.style.color = isRed ? "#fb7185" : "#e5e7eb";
          cardEl.textContent = `${card.rank}${card.suit}`;
          casterHandRow.appendChild(cardEl);
        });
      }

      casterHandBlock.appendChild(casterLabelRow);
      casterHandBlock.appendChild(casterHandRow);
      content.appendChild(casterHandBlock);
    }

    // 说明文字
    const desc = document.createElement("p");
    desc.className = "text-sm text-slate-300 mb-4 text-center";
    desc.textContent =
      "从每位其他玩家手中各选择一张牌，12秒内未选择完成则自动为剩余玩家分配点数最大的牌。";

    // 卡片容器（每个受害者一行：左侧玩家信息，右侧该玩家全部手牌，可点击选择）
    const cardsContainer = document.createElement("div");
    cardsContainer.className = "space-y-3";

    const victimHandsForUi = Array.isArray(skill.victimHandsForUi)
      ? skill.victimHandsForUi
      : [];

    // 用于在前端层面记录"每个受害者当前被选中的哪一张牌"，以支持持久高亮与反选
    const selectedIndexByVictim = {};
    const selectedElByVictim = {};

    const applySelectedStyle = (el) => {
      if (!el) return;
      el.classList.remove("border-slate-500");
      el.classList.add(
        "border-amber-400",
        "shadow-lg",
        "shadow-amber-400/40",
        "bg-slate-800"
      );
    };

    const applyUnselectedStyle = (el) => {
      if (!el) return;
      el.classList.remove(
        "border-amber-400",
        "shadow-lg",
        "shadow-amber-400/40",
        "bg-slate-800"
      );
      if (!el.classList.contains("border-slate-500")) {
        el.classList.add("border-slate-500");
      }
    };

    skill.victims.forEach((victim, victimIndex) => {
      const victimHand = victimHandsForUi[victimIndex] || [];

      const row = document.createElement("div");
      row.className =
        "flex flex-col gap-3 bg-slate-900/80 border border-slate-600 rounded-2xl p-4";

      // 顶部：玩家信息 + 提示
      const topRow = document.createElement("div");
      topRow.className = "flex items-center justify-between";

      // 玩家信息
      const playerInfo = document.createElement("div");
      playerInfo.className = "flex items-center gap-3";

      const badge = document.createElement("div");
      badge.className =
        "inline-flex h-10 w-10 items-center justify-center rounded-full bg-sky-500 text-slate-900 text-sm font-bold";
      badge.textContent = victim.isMain ? "主" : "AI";

      const name = document.createElement("span");
      name.className = "text-sm font-semibold text-slate-100";
      name.textContent = victim.isMain ? "主玩家" : `AI玩家`;

      playerInfo.appendChild(badge);
      playerInfo.appendChild(name);

      const hint = document.createElement("span");
      hint.className = "text-xs text-amber-200";
      if (typeof onSelectCard === "function" && victimHand.length) {
        hint.textContent = "从该玩家手中选择一张牌（可再次点击取消或重新选择）";
      } else if (!victimHand.length) {
        hint.textContent = "该玩家暂无手牌";
      } else {
        hint.textContent = "等待系统自动抽牌...";
      }

      topRow.appendChild(playerInfo);
      topRow.appendChild(hint);

      // 底部：该玩家全部手牌，可点击选择
      const handRow = document.createElement("div");
      handRow.className = "flex flex-wrap gap-1 mt-1";

      if (!victimHand.length) {
        const empty = document.createElement("span");
        empty.className = "text-[10px] text-slate-500";
        empty.textContent = "该玩家当时没有手牌";
        handRow.appendChild(empty);
      } else {
        const limitValue =
          typeof skill.drawLimitValue === "number" && skill.drawLimitValue > 0
            ? skill.drawLimitValue
            : 0;

        victimHand.forEach((card, cardIndex) => {
          const isRed = card.suit === "♥" || card.suit === "♦";
          const cardEl = document.createElement("span");
          cardEl.className =
            "inline-flex items-center justify-center rounded border border-slate-500 bg-slate-900/90 px-1.5 py-0.5 text-[10px] transition";
          cardEl.textContent = `${card.rank}${card.suit}`;

          const value = getCardValue(card.rank);
          const withinLimit = !limitValue || value <= limitValue;

          if (withinLimit) {
            cardEl.style.color = isRed ? "#fb7185" : "#e5e7eb";
          } else {
            // 超出上限的牌仅作灰显提示，不可点击
            cardEl.style.color = "#64748b";
            cardEl.classList.add("opacity-60");
            cardEl.title = "点数超过本次顺子可抽范围，无法选择";
          }

          if (typeof onSelectCard === "function" && withinLimit) {
            cardEl.classList.add(
              "cursor-pointer",
              "hover:border-amber-400",
              "hover:text-amber-300"
            );
            cardEl.addEventListener("click", () => {
              const prevIndex = selectedIndexByVictim[victimIndex];
              const prevEl = selectedElByVictim[victimIndex];

              if (prevIndex === cardIndex) {
                // 再次点击同一张牌：反选
                selectedIndexByVictim[victimIndex] = undefined;
                selectedElByVictim[victimIndex] = null;
                applyUnselectedStyle(cardEl);
                onSelectCard(victimIndex, cardIndex, false);
              } else {
                // 选择该玩家的另一张牌：取消旧选中，仅保留当前这一张
                if (prevEl) {
                  applyUnselectedStyle(prevEl);
                }
                selectedIndexByVictim[victimIndex] = cardIndex;
                selectedElByVictim[victimIndex] = cardEl;
                applySelectedStyle(cardEl);
                onSelectCard(victimIndex, cardIndex, true);
              }
            });
          }

          handRow.appendChild(cardEl);
        });
      }

      row.appendChild(topRow);
      row.appendChild(handRow);
      cardsContainer.appendChild(row);
    });

    // 倒计时显示
    const countdown = document.createElement("div");
    countdown.id = "lotteryCountdown";
    countdown.className =
      "mt-4 text-center text-lg font-semibold text-amber-300";
    countdown.textContent = `${SKILL_TIMING_CONFIG.LOTTERY_COUNTDOWN_SEC}秒后自动分配...`;

    content.appendChild(title);
    content.appendChild(desc);
    content.appendChild(cardsContainer);

    // 操作按钮区（仅在主玩家可手动选牌时显示）
    if (typeof onConfirmSelection === "function") {
      const actionsRow = document.createElement("div");
      actionsRow.className = "mt-4 flex justify-center";

      const confirmBtn = document.createElement("button");
      confirmBtn.className =
        "px-4 py-2 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-900 font-semibold text-sm shadow shadow-amber-500/40 transition";
      confirmBtn.textContent = "确认抽牌";
      confirmBtn.addEventListener("click", () => {
        onConfirmSelection();
      });

      actionsRow.appendChild(confirmBtn);
      content.appendChild(actionsRow);
    }

    content.appendChild(countdown);

    lotteryOverlay.innerHTML = "";
    lotteryOverlay.appendChild(content);
    lotteryOverlay.style.display = "flex";

    // 启动倒计时动画
    let remainingSeconds = SKILL_TIMING_CONFIG.LOTTERY_COUNTDOWN_SEC;
    const countdownInterval = setInterval(() => {
      remainingSeconds--;
      if (remainingSeconds > 0) {
        countdown.textContent = `${remainingSeconds}秒后自动分配...`;
      } else {
        countdown.textContent = "正在分配...";
        clearInterval(countdownInterval);
      }
    }, 1000);

    // 保存interval ID以便清理
    lotteryOverlay.countdownInterval = countdownInterval;
  }

  // 隐藏抽奖界面
  hideLotteryUI() {
    const lotteryOverlay = document.getElementById("lotteryOverlay");
    if (lotteryOverlay) {
      // 清理倒计时
      if (lotteryOverlay.countdownInterval) {
        clearInterval(lotteryOverlay.countdownInterval);
      }
      lotteryOverlay.style.display = "none";
      lotteryOverlay.innerHTML = "";
    }
  }

  // 飞机技能：展示小鸟抛下玩家后的选牌与伤害计算结果
  showPlaneSelection(planeSkill, onClose) {
    if (!planeSkill || !Array.isArray(planeSkill.victims)) return;

    let overlay = document.getElementById("planeOverlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "planeOverlay";
      overlay.className =
        "fixed inset-0 flex items-center justify-center bg-slate-900/90 backdrop-blur-sm z-50";
      document.body.appendChild(overlay);
    } else {
      overlay.style.display = "";
      overlay.innerHTML = "";
    }


    const content = document.createElement("div");
    content.className =
      "bg-slate-800 border-2 border-emerald-400 rounded-3xl p-6 max-w-4xl w-full mx-4 shadow-2xl shadow-emerald-400/40";

    const title = document.createElement("h2");
    title.className =
      "text-2xl font-black text-emerald-300 mb-4 text-center flex items-center justify-center gap-2";
    title.innerHTML = `
      <span class="text-3xl">🕊️</span>
      小鸟俯冲！飞机结算
      <span class="text-3xl">🕊️</span>
    `;

    const desc = document.createElement("p");
    desc.className = "text-sm text-slate-300 mb-4 text-center";
    desc.textContent =
      "小鸟抓起其他玩家绕场飞行后，将其重重摔下，这里展示本次飞机对每名玩家的伤害计算结果以及当时的手牌情况。";

    // 始终使用上下两层纵向排布
    const grid = document.createElement("div");
    grid.className = "flex flex-col gap-4";

    planeSkill.victims.forEach((info) => {
      const formula = info.formulaText || "";

      const victimHand = Array.isArray(info.handSnapshot)
        ? info.handSnapshot
        : [];

      const panel = document.createElement("div");
      panel.className =
        "bg-slate-900/90 border border-slate-600 rounded-2xl p-4 flex flex-col gap-2";

      const header = document.createElement("div");
      header.className = "flex items-center justify-between";

      const left = document.createElement("div");
      left.className = "flex items-center gap-2";

      const badge = document.createElement("div");
      badge.className =
        "inline-flex h-8 w-8 items-center justify-center rounded-full bg-emerald-400 text-slate-900 text-xs font-bold";
      badge.textContent = info.isMain ? "主" : "AI";

      const name = document.createElement("span");
      name.className = "text-sm font-semibold text-slate-100";
      name.textContent = info.name || (info.isMain ? "主玩家" : "AI玩家");

      left.appendChild(badge);
      left.appendChild(name);

      const dmg = document.createElement("span");
      dmg.className = "text-sm font-bold text-rose-300";
      dmg.textContent = info.damage && info.damage > 0 ? `- ${info.damage} HP` : "未造成伤害";

      header.appendChild(left);
      header.appendChild(dmg);

      const cardsRow = document.createElement("div");
      cardsRow.className = "flex flex-wrap gap-1 mt-1";

      const cardEls = [];

      if (victimHand.length) {
        victimHand.forEach((c) => {
          const isRed = c.suit === "♥" || c.suit === "♦";
          const el = document.createElement("span");
          el.className =
            "inline-flex items-center justify-center rounded border px-1.5 py-0.5 text-[10px]";
          el.classList.add("border-slate-500", "bg-slate-950/80");
          el.style.color = isRed ? "#fb7185" : "#e5e7eb";
          el.textContent = `${c.rank}${c.suit}`;
          cardsRow.appendChild(el);
          cardEls.push(el);
        });
      } else {
        const empty = document.createElement("span");
        empty.className = "text-[10px] text-slate-500";
        empty.textContent = "该玩家当时没有手牌";
        cardsRow.appendChild(empty);
      }

      const formulaRow = document.createElement("p");
      formulaRow.className = "mt-2 text-xs text-emerald-200";
      formulaRow.textContent = formula;

      panel.appendChild(header);
      panel.appendChild(cardsRow);
      if (formula) {
        panel.appendChild(formulaRow);
      }

      grid.appendChild(panel);

      // 已不再进行随机抽牌动画，这里保留静态展示受击者当时的完整手牌与伤害公式
    });

    const bottomRow = document.createElement("div");
    bottomRow.className = "mt-4 flex justify-center";

    const btn = document.createElement("button");
    btn.className =
      "px-4 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-900 font-semibold text-sm shadow shadow-emerald-500/40 transition";
    btn.textContent = "知道了";
    btn.addEventListener("click", () => {
      if (typeof onClose === "function") {
        onClose();
      }
    });

    bottomRow.appendChild(btn);

    content.appendChild(title);
    content.appendChild(desc);
    content.appendChild(grid);
    content.appendChild(bottomRow);

    overlay.innerHTML = "";
    overlay.appendChild(content);
    overlay.style.display = "flex";
  }

  hidePlaneSelection() {
    const overlay = document.getElementById("planeOverlay");
    if (overlay) {
      overlay.style.display = "none";
      overlay.innerHTML = "";
    }
  }

  // 在游戏画面上飘过一条短暂的提示文本
  showFloatingMessage(text) {
    if (!text) return;

    let container = document.getElementById("floatingMessageContainer");
    if (!container) {
      container = document.createElement("div");
      container.id = "floatingMessageContainer";
      container.className =
        "pointer-events-none fixed inset-0 flex items-start justify-center z-40";
      document.body.appendChild(container);
    }

    const msg = document.createElement("div");
    msg.className =
      "mt-16 px-4 py-2 rounded-full bg-amber-500/90 text-slate-900 text-sm shadow-lg shadow-amber-500/50 transition-opacity duration-500";
    msg.textContent = text;
    container.appendChild(msg);

    // 短暂停留后逐渐淡出并移除
    setTimeout(() => {
      msg.style.opacity = "0";
      setTimeout(() => {
        if (msg.parentElement) {
          msg.parentElement.removeChild(msg);
        }
        if (container && !container.children.length) {
          if (container.parentElement) {
            container.parentElement.removeChild(container);
          }
        }
      }, 500);
    }, 1500);
  }
 }

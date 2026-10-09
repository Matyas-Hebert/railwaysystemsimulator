import * as settings from "./settings.js";
import * as walking from "./walking.js";
import * as data from "../generated/timetable.js";
import * as constants from "./constants.js";
import * as clock from "./clock.js";
import * as config from "../generated/config.js";

export class GameState {
    #currentPosition = null;
    #pinnedStations = [];
    #settings = { developer: false };
    #money = 0;
    #deliveryOrders = [];
    #pinnedDeliveryIds = [];
    #visitedLines = [];
    #visitedLineIds = new Set();
    #visitedStationIds = new Set();
    #collectionProgress = {
        stationsByDistrict: {},
        stationsByCountry: {},
        stationsByCountryAndDistrict: {},
        linesByCompany: {},
        linesByCompanyAndType: {}
    };
    #collectedDelayReasons = [];
    #autoBoardSelection = null;
    #autoExitStationId = null;
    #spentOnAutoBoard = 0;
    #spentOnAutoExit = 0;
    #isLoading = false;
    #stationVisitState = {
        stationId: null,
        enteredAt: null,
        previousLineId: null,
        previousTripId: null,
        visitedStationIds: []
    };
    #stations;
    #lines;
    #stationIdByLonLat;
    #sleepStatus = {
        phase: "awake", 
        phaseStartedAt: null,
        expectedAwakeTime: null, 
        voluntary: false 
    };
    #energy = 5000;
    #maxEnergy = 5000;
    #energySnapshot = {
        positionAtIdleStart: null, 
        energyRate: constants.ENERGY_RESTORATION_IDLE,
        lastEnergy: 5000,
        idleStartTime: null,
        savedAt: Date.now()
    }
    #timeTravelled = 0;
    #timeDilatation = 1;
    #positionChangeHandler = null;
    #connectionStateChangeHandler = null;
    #usesRemaining = [];
    #selectedOperator = 0;
    #openedOperatorSelection = false;
    #operatorCount;

    constructor(stations, stationIdByLonLat, lines = [], operatorCount = 0) {
        if (!Number.isInteger(operatorCount) || operatorCount < 0) {
            throw new TypeError("Operator count must be a non-negative integer.");
        }
        this.#operatorCount = operatorCount;
        this.#usesRemaining = Array(operatorCount).fill(0);
        this.#stations = stations;
        this.#lines = lines;
        this.#stationIdByLonLat = stationIdByLonLat;
        this.#isLoading = true;
        this.#load();
        this.#isLoading = false;
    }

    getStationShops(stationId){
        return this.#stations[stationId].shops;
    }

    getDateOfCreation(stationId) {
        const normalizedStationId = Number(stationId);
        if (!Number.isInteger(normalizedStationId)
            || !this.#stations[normalizedStationId]) {
            throw new TypeError("A valid stationId is required.");
        }

        const daysBetweenStations = 186 * 365 / this.#stations.length;
        const millisecondsPerDay = 24 * 60 * 60 * 1000;
        const creationDate = new Date(
            Date.UTC(1840, 0, 1)
            + normalizedStationId * daysBetweenStations * millisecondsPerDay
        );
        const monthNames = [
            "ledna", "února", "března", "dubna", "května", "června",
            "července", "srpna", "září", "října", "listopadu", "prosince"
        ];

        return `${creationDate.getUTCDate()}. ${monthNames[creationDate.getUTCMonth()]} ${creationDate.getUTCFullYear()}`;
    }

    getCurrentPosition() {
        return this.#currentPosition === null ? null : structuredClone(this.#currentPosition);
    }
    setPositionChangeHandler(handler) {
        if (handler !== null && typeof handler !== "function") {
            throw new TypeError("Position change handler must be a function or null.");
        }
        this.#positionChangeHandler = handler;
    }

    setConnectionStateChangeHandler(handler) {
        if (handler !== null && typeof handler !== "function") {
            throw new TypeError("Connection state change handler must be a function or null.");
        }
        this.#connectionStateChangeHandler = handler;
    }

    getUsesRemaining() {
        return [...this.#usesRemaining];
    }

    setUsesRemaining(usesRemaining) {
        if (!Array.isArray(usesRemaining)
            || usesRemaining.length !== this.#operatorCount
            || usesRemaining.some(uses =>
                !Number.isInteger(uses) || uses < 0
            )) {
            throw new TypeError(
                "Uses remaining must contain one non-negative integer per operator."
            );
        }
        this.#usesRemaining = [...usesRemaining];
        localStorage.setItem(
            "_usesremaining",
            JSON.stringify(this.#usesRemaining)
        );
        if (this.#connectionStateChangeHandler !== null) {
            this.#connectionStateChangeHandler();
        }
    }

    getSleepStatus() {
        return structuredClone(this.#sleepStatus);
    }

    setSleepStatus(status) {
        if (!["awake", "fallingAsleep", "asleep"].includes(status?.phase)
            || (status.phase !== "awake" && !Number.isFinite(status.phaseStartedAt))
            || (status.phase === "asleep" && !Number.isFinite(status.expectedAwakeTime))) {
            throw new TypeError("Invalid sleep status.");
        }
        this.#sleepStatus = {
            phase: status.phase,
            phaseStartedAt: status.phase === "awake" ? null : status.phaseStartedAt,
            expectedAwakeTime: status.phase === "asleep" ? status.expectedAwakeTime : null,
            voluntary: status.voluntary === true
        };
        localStorage.setItem("_sleepStatus", JSON.stringify(this.#sleepStatus));
    }

    setVoluntarySleep(voluntary) {
        this.#sleepStatus.voluntary = voluntary;
        localStorage.setItem("_sleepStatus", JSON.stringify(this.#sleepStatus));
    }

    getEnergy() {
        return this.#energy;
    }

    getEnergySnapshot() {
        return this.#energySnapshot;
    }

    setEnergy(newEnergy) {
        if (!Number.isFinite(newEnergy)) {
            throw new TypeError("Energy must be a finite number.");
        }

        this.#energy = Math.max(0, Math.min(newEnergy, this.#maxEnergy));
        localStorage.setItem("_energy", String(this.#energy));
    }

    #readEnergy() {
        const stored = Number.parseFloat(localStorage.getItem("_energy"), 10);
        return Number.isNaN(stored) ? 5000 : stored;
    }

    #readEnergySnapshot() {
        const stored = JSON.parse(localStorage.getItem("_energySnapshot"));
        return stored == null ? {
            positionAtIdleStart: null, 
            energyRate: constants.ENERGY_RESTORATION_IDLE,
            lastEnergy: 5000,
            idleStartTime: null,
            savedAt: clock.getCurrentTimeInMilliseconds(this.#timeTravelled)} : stored;
    }

    setEnergySnapshotObject(energySnapshot){
        this.#energySnapshot = energySnapshot;

        localStorage.setItem(
            "_energySnapshot",
            JSON.stringify(this.#energySnapshot)
        );
    }

    setEnergySnapshot(positionAtIdleStart, energyRate, lastEnergy, idleStartTime, savedAt){
        this.setEnergySnapshotPosition(positionAtIdleStart);
        this.setEnergySnapshotRate(energyRate);
        this.setEnergySnapshotLastEnergy(lastEnergy);
        this.setEnergySnapshotIdleStartTime(idleStartTime);
        this.setEnergySnapshotSavedAt(savedAt);
    }

    setEnergySnapshotPosition(positionAtIdleStart){
        this.#energySnapshot.positionAtIdleStart = positionAtIdleStart;
        localStorage.setItem(
            "_energySnapshot",
            JSON.stringify(this.#energySnapshot)
        );
    }

    setEnergySnapshotRate(energyRate){
        this.#energySnapshot.energyRate = energyRate;
        localStorage.setItem(
            "_energySnapshot",
            JSON.stringify(this.#energySnapshot)
        );
    }

    setEnergySnapshotLastEnergy(lastEnergy){
        this.#energySnapshot.lastEnergy = lastEnergy;
        localStorage.setItem(
            "_energySnapshot",
            JSON.stringify(this.#energySnapshot)
        );
    }

    setEnergySnapshotIdleStartTime(idleStartTime){
        this.#energySnapshot.idleStartTime = idleStartTime;
        localStorage.setItem(
            "_energySnapshot",
            JSON.stringify(this.#energySnapshot)
        );
    }

    setEnergySnapshotSavedAt(savedAt){
        this.#energySnapshot.savedAt = savedAt;
        localStorage.setItem(
            "_energySnapshot",
            JSON.stringify(this.#energySnapshot)
        );
    }

    getMaxEnergy() {
        return this.#maxEnergy;
    }

    setMaxEnergy(newMaxEnergy) {
        if (!Number.isFinite(newMaxEnergy) || newMaxEnergy <= 0) {
            throw new TypeError("Maximum energy must be a positive finite number.");
        }

        this.#maxEnergy = newMaxEnergy;
        localStorage.setItem("_maxEnergy", String(this.#maxEnergy));

        if (this.#energy > this.#maxEnergy) {
            this.setEnergy(this.#maxEnergy);
        }
    }

    #readMaxEnergy() {
        const stored = parseInt(localStorage.getItem("_maxEnergy"), 10);
        return Number.isNaN(stored) ? 5000 : stored;
    }

    getSelectedOperator() {
        return this.#selectedOperator;
    }

    setSelectedOperator(selectedOperator) {
        if (!Number.isInteger(selectedOperator)
            || selectedOperator < 0
            || selectedOperator > this.#operatorCount) {
            throw new TypeError(
                "Selected operator must be 0 for Wi-Fi or a configured operator number."
            );
        }
        this.#selectedOperator = selectedOperator;
        localStorage.setItem(
            "_selectedoperator",
            String(this.#selectedOperator)
        );
        if (this.#connectionStateChangeHandler !== null) {
            this.#connectionStateChangeHandler();
        }
    }

    getOpenedOperatorSelection() {
        return this.#openedOperatorSelection;
    }

    setOpenedOperatorSelection(opened) {
        if (typeof opened !== "boolean") {
            throw new TypeError("Opened operator selection must be a boolean.");
        }
        this.#openedOperatorSelection = opened;
    }


    compareTrains(train1, train2){
        if (train1?.transporttype !== constants.TRANSPORT_TYPE.TRAIN || train2 === null){
            return false;
        }
        if (train1.day != train2.day){
            return false;
        }
        if (train1.lineID != train2.lineID){
            return false;
        }
        if (train1.tripID != train2.tripID){
            return false;
        }
        return true;
    }

    setCurrentPosition(position) {
        const nextPosition = position === null ? null : structuredClone(position);
        const positionChanged = !this.#isLoading
            && this.#hasPlayerPositionChanged(this.#currentPosition, nextPosition);
        if (positionChanged) {
            const plannedAutoBoardTrain = this.getAutoBoardSelection();
            if (plannedAutoBoardTrain !== null
                && !this.compareTrains(nextPosition, plannedAutoBoardTrain)) {
                this.returnAutoTravel();
            }
            else if (plannedAutoBoardTrain !== null) {
                this.setAutoBoardSelection(null);
            }

            const isBoardingTrain = nextPosition?.transporttype === constants.TRANSPORT_TYPE.TRAIN;
            if (!isBoardingTrain) {
                this.setAutoExitStationId(null);
            }
        }
        this.#currentPosition = nextPosition;
        this.#saveCurrentPosition();
        if (positionChanged && this.#positionChangeHandler !== null) {
            this.#positionChangeHandler(this.getCurrentPosition());
        }
    }

    updateCurrentPosition(changes) {
        if (this.#currentPosition === null) throw new Error("Game has not started.");
        changes = structuredClone(changes);
        if ("coords" in changes
            && Number.isFinite(changes.coords?.lat)
            && Number.isFinite(changes.coords?.lon)) {
            changes.iwd = walking.getClosestStationIds(changes.coords);
        }
        this.setCurrentPosition({ ...this.#currentPosition, ...structuredClone(changes) });
    }

    getPinnedStations() {
        return [...this.#pinnedStations];
    }

    setPinnedStations(stationIds) {
        this.#pinnedStations = [...stationIds];
        const storedStations = this.#pinnedStations
            .map(stationId => this.#toLonLatId(stationId))
            .filter(lonLatId => lonLatId != null);
        localStorage.setItem("_pinnedstations", JSON.stringify(storedStations));
    }

    addPinnedStation(stationId) {
        if (!this.#pinnedStations.includes(stationId)) {
            this.setPinnedStations([...this.#pinnedStations, stationId]);
        }
    }

    removePinnedStation(stationId) {
        this.setPinnedStations(this.#pinnedStations.filter(id => id !== stationId));
    }

    getSettings() {
        return structuredClone(this.#settings);
    }

    setSettings(settings) {
        this.#settings = structuredClone(settings);
        localStorage.setItem("_settings", JSON.stringify(this.#settings));
    }

    updateSettings(changes) {
        this.setSettings({ ...this.#settings, ...structuredClone(changes) });
    }

    getMoney() {
        return this.#money;
    }

    setMoney(money) {
        if (!Number.isFinite(money)) {
            throw new TypeError("Money must be a finite number.");
        }
        this.#money = money;
        localStorage.setItem("_money", String(this.#money));
        settings.renderMoney();
    }

    buyWithMoney(money) {
        if (this.getMoney() < money){
            return;
        }
        this.setMoney(this.getMoney()-money);
    }

    getDeliveryOrders() {
        return structuredClone(this.#deliveryOrders);
    }

    setDeliveryOrders(orders) {
        this.#deliveryOrders = structuredClone(orders);
        const storedOrders = this.#deliveryOrders.map(order => {
            const storedOrder = structuredClone(order);
            storedOrder.startStationLonLatId = this.#getOrderStationLonLatId(order.start);
            storedOrder.endStationLonLatId = this.#getOrderStationLonLatId(order.end);
            delete storedOrder.start;
            delete storedOrder.end;
            return storedOrder;
        });
        localStorage.setItem("_objednavky", JSON.stringify(storedOrders));
    }

    getPinnedDeliveryIds() {
        return [...this.#pinnedDeliveryIds];
    }

    setPinnedDeliveryIds(orderIds) {
        this.#pinnedDeliveryIds = [...orderIds];
        localStorage.setItem("_pinnedorders", JSON.stringify(this.#pinnedDeliveryIds));
    }

    getAutoExitStationId(lineID) {
        const normalizedLineID = Number(lineID);
        const line = data.timetable.lines[normalizedLineID];
        if (!Number.isInteger(normalizedLineID) || !line) {
            throw new TypeError("A valid data.timetable lineID is required.");
        }
        if (this.#autoExitStationId === null) return null;

        return line.stops.some(stop => stop.sid === this.#autoExitStationId)
            ? this.#autoExitStationId
            : null;
    }

    getSpentOnAutoBoard() {
        return this.#spentOnAutoBoard;
    }

    setSpentOnAutoBoard(amount) {
        if (!Number.isFinite(amount) || amount < 0) {
            throw new TypeError("Spent auto-board amount must be a non-negative finite number.");
        }
        this.#spentOnAutoBoard = amount;
        if (amount === 0) localStorage.removeItem("_spentonautoboard");
        else localStorage.setItem("_spentonautoboard", String(amount));
    }

    getSpentOnAutoExit() {
        return this.#spentOnAutoExit;
    }

    setSpentOnAutoExit(amount) {
        if (!Number.isFinite(amount) || amount < 0) {
            throw new TypeError("Spent auto-exit amount must be a non-negative finite number.");
        }
        this.#spentOnAutoExit = amount;
        if (amount === 0) localStorage.removeItem("_spentonautoexit");
        else localStorage.setItem("_spentonautoexit", String(amount));
    }

    getTimeTravelled() {
        return this.#timeTravelled;
    }

    getTimeDilatation() {
        return this.#timeDilatation;
    }

    setTimeState(timeTravelled, timeDilatation) {
        if (!Number.isFinite(timeTravelled)) {
            throw new TypeError("Time travelled must be a finite number.");
        }
        if (!Number.isFinite(timeDilatation) || timeDilatation <= 0) {
            throw new TypeError("Time dilatation must be a positive finite number.");
        }
        this.#timeTravelled = timeTravelled;
        this.#timeDilatation = timeDilatation;
        localStorage.setItem("_timetraveldelta", String(timeTravelled));
        localStorage.setItem("_timedilatation", String(timeDilatation));
    }

    setTimeTravelled(timeTravelled) {
        this.setTimeState(timeTravelled, this.#timeDilatation);
    }

    setTimeDilatation(timeDilatation) {
        this.setTimeState(this.#timeTravelled, timeDilatation);
    }

    timeTravel(timeTravelledSeconds) {
        if (!Number.isFinite(timeTravelledSeconds)) {
            throw new TypeError("Time travel change must be a finite number.");
        }
        this.setTimeTravelled(this.#timeTravelled + timeTravelledSeconds);
    }

    timeDilatate(timeDilatationMultiplier) {
        if (!Number.isFinite(timeDilatationMultiplier) || timeDilatationMultiplier <= 0) {
            throw new TypeError("Time dilatation multiplier must be positive and finite.");
        }
        this.setTimeDilatation(this.#timeDilatation * timeDilatationMultiplier);
    }

    setAutoExitStationId(stationId) {
        if (stationId === null) {
            this.#autoExitStationId = null;
            this.setSpentOnAutoExit(0);
            localStorage.removeItem("_autoexitstation");
            return;
        }

        const normalizedStationId = this.#toStationId(stationId);
        if (normalizedStationId === null) {
            throw new TypeError("Automatic exit must reference a valid station.");
        }
        this.#autoExitStationId = normalizedStationId;
        localStorage.setItem(
            "_autoexitstation",
            JSON.stringify(this.#toLonLatId(normalizedStationId))
        );
    }
    getAutoBoardSelection() {
        return this.#autoBoardSelection === null
            ? null
            : structuredClone(this.#autoBoardSelection);
    }

    setAutoBoardSelection(selection) {
        if (selection === null) {
            this.#autoBoardSelection = null;
            this.setSpentOnAutoBoard(0);
            localStorage.removeItem("_autoboardselection");
            return;
        }

        const normalized = {
            lineID: Number(selection.lineID),
            tripID: Number(selection.tripID),
            day: Number(selection.day),
            stopIndex: selection.stopIndex == null
                ? null
                : Number(selection.stopIndex)
        };
        if (!Number.isInteger(normalized.lineID)
            || !Number.isInteger(normalized.tripID)
            || !Number.isInteger(normalized.day)
            || (normalized.stopIndex !== null
                && !Number.isInteger(normalized.stopIndex))) {
            throw new TypeError("Automatic boarding selection must contain integer lineID, tripID and day values.");
        }
        this.#autoBoardSelection = normalized;
        localStorage.setItem("_autoboardselection", JSON.stringify(normalized));
    }

    purchaseAutoTravel({
        autoBoardSelection,
        autoExitStationId = null,
        spentOnAutoBoard,
        spentOnAutoExit = 0
    }) {
        const normalizedSelection = {
            lineID: Number(autoBoardSelection?.lineID),
            tripID: Number(autoBoardSelection?.tripID),
            day: Number(autoBoardSelection?.day),
            stopIndex: autoBoardSelection?.stopIndex == null
                ? null
                : Number(autoBoardSelection.stopIndex)
        };
        const normalizedExitStationId = autoExitStationId === null
            ? null
            : this.#toStationId(autoExitStationId);
        if (!Number.isInteger(normalizedSelection.lineID)
            || !Number.isInteger(normalizedSelection.tripID)
            || !Number.isInteger(normalizedSelection.day)
            || (normalizedSelection.stopIndex !== null
                && !Number.isInteger(normalizedSelection.stopIndex))
            || (autoExitStationId !== null && normalizedExitStationId === null)
            || !Number.isFinite(spentOnAutoBoard)
            || spentOnAutoBoard < 0
            || !Number.isFinite(spentOnAutoExit)
            || spentOnAutoExit < 0) {
            throw new TypeError("Automatic travel purchase contains invalid values.");
        }

        const price = spentOnAutoBoard + spentOnAutoExit;
        const refundable = this.#spentOnAutoBoard + this.#spentOnAutoExit;
        if (this.#money + refundable < price) return false;

        this.setMoney(this.#money + refundable - price);
        this.setAutoBoardSelection(normalizedSelection);
        this.setAutoExitStationId(normalizedExitStationId);
        this.setSpentOnAutoBoard(spentOnAutoBoard);
        this.setSpentOnAutoExit(spentOnAutoExit);
        return true;
    }

    purchaseManualAutoJourney(autoExitStationId, spentOnAutoExit) {
        const normalizedExitStationId = this.#toStationId(autoExitStationId);
        if (normalizedExitStationId === null
            || !Number.isFinite(spentOnAutoExit)
            || spentOnAutoExit < 0) {
            throw new TypeError("Manual automatic journey purchase contains invalid values.");
        }

        const refundable = this.#spentOnAutoBoard + this.#spentOnAutoExit;
        if (this.#money + refundable < spentOnAutoExit) return false;

        this.setMoney(this.#money + refundable - spentOnAutoExit);
        this.setAutoBoardSelection(null);
        this.setAutoExitStationId(normalizedExitStationId);
        this.setSpentOnAutoExit(spentOnAutoExit);
        return true;
    }

    rebookAutoExit(autoExitStationId, priceDifference) {
        const normalizedExitStationId = this.#toStationId(autoExitStationId);
        if (normalizedExitStationId === null || !Number.isFinite(priceDifference)) {
            throw new TypeError("Automatic exit rebooking contains invalid values.");
        }

        const nextSpentOnAutoExit = this.#spentOnAutoExit + priceDifference;
        if (nextSpentOnAutoExit < 0 || this.#money < priceDifference) return false;

        this.setMoney(this.#money - priceDifference);
        this.setAutoExitStationId(normalizedExitStationId);
        this.setSpentOnAutoExit(nextSpentOnAutoExit);
        return true;
    }

    returnAutoTravel() {
        const refundable = this.#spentOnAutoBoard + this.#spentOnAutoExit;
        if (refundable === 0) return 0;

        this.setMoney(this.#money + refundable);
        this.setAutoBoardSelection(null);
        this.setAutoExitStationId(null);
        return refundable;
    }
    getCollectedDelayReasons() {
        return [...this.#collectedDelayReasons];
    }

    setCollectedDelayReasons(delayReasons) {
        const validIds = new Set(config.delayReasons.map(reason => reason[3]));
        const normalized = delayReasons.flatMap(savedReason => {
            if (validIds.has(savedReason)) return [savedReason];
            return config.delayReasons
                .filter(reason => reason[0] === savedReason)
                .map(reason => reason[3]);
        });
        this.#collectedDelayReasons = [...new Set(normalized)];
        localStorage.setItem("_collecteddelayreasons", JSON.stringify(this.#collectedDelayReasons));
    }

    addCollectedDelayReason(delayReason) {
        if (typeof delayReason !== "string"
            || delayReason.length === 0
            || this.#collectedDelayReasons.includes(delayReason)) {
            return false;
        }
        this.setCollectedDelayReasons([...this.#collectedDelayReasons, delayReason]);
        return true;
    }
    getVisitedLines() {
        return [...this.#visitedLines];
    }

    hasVisitedLine(lineId) {
        return this.#visitedLineIds.has(Number(lineId));
    }

    getCollectionProgress() {
        return structuredClone(this.#collectionProgress);
    }

    getVisitedStationCountForCountry(country) {
        return this.#collectionProgress.stationsByCountry[country] ?? 0;
    }

    getVisitedStationCountForCountryAndDistrict(country, district) {
        return this.#collectionProgress.stationsByCountryAndDistrict[country]?.[district] ?? 0;
    }

    getVisitedStationCountForDistrict(district) {
        return this.#collectionProgress.stationsByDistrict[district] ?? 0;
    }

    getVisitedLineCountForCompany(company) {
        return this.#collectionProgress.linesByCompany[company] ?? 0;
    }

    getVisitedLineCountForCompanyAndType(company, type) {
        return this.#collectionProgress.linesByCompanyAndType[company]?.[type] ?? 0;
    }

    setVisitedLines(lineIds) {
        this.#visitedLines = [...new Set(lineIds
            .map(Number)
            .filter(Number.isInteger))];
        this.#visitedLineIds = new Set(this.#visitedLines);
        this.#rebuildLineCollectionProgress();
        localStorage.setItem("_visitedlines", JSON.stringify(this.#visitedLines));
        this.#saveCollectionProgress();
    }

    addVisitedLine(lineId) {
        lineId = Number(lineId);
        if (Number.isInteger(lineId) && !this.#visitedLineIds.has(lineId)) {
            this.setVisitedLines([...this.#visitedLines, lineId]);
            return true;
        }
        return false;
    }

    hasVisitedStation(stationId) {
        return this.#visitedStationIds.has(Number(stationId));
    }
    getStationVisitState() {
        return structuredClone(this.#stationVisitState);
    }

    setStationVisitState(visitState) {
        const stationReference = visitState.stationId ?? visitState.stationLonLatId;
        const visitedStationReferences = visitState.visitedStationIds
            ?? visitState.visitedStationLonLatIds;
        const visitedStationIds = this.#normalizeVisitedStationIds(visitedStationReferences);
        const visitsChanged = visitedStationIds.length !== this.#stationVisitState.visitedStationIds.length
            || visitedStationIds.some(stationId => !this.#visitedStationIds.has(stationId));
        this.#stationVisitState = {
            stationId: this.#toStationId(stationReference),
            enteredAt: Number.isFinite(visitState.enteredAt) ? visitState.enteredAt : null,
            previousLineId: visitState.previousLineId ?? null,
            previousTripId: visitState.previousTripId ?? null,
            visitedStationIds
        };
        if (visitsChanged) {
            this.#visitedStationIds = new Set(visitedStationIds);
            this.#rebuildStationCollectionProgress();
            this.#saveCollectionProgress();
        }
        const storedState = {
            stationLonLatId: this.#toLonLatId(this.#stationVisitState.stationId),
            enteredAt: this.#stationVisitState.enteredAt,
            previousLineId: this.#stationVisitState.previousLineId,
            previousTripId: this.#stationVisitState.previousTripId,
            visitedStationLonLatIds: this.#stationVisitState.visitedStationIds
                .map(stationId => this.#toLonLatId(stationId))
                .filter(lonLatId => lonLatId != null)
        };
        localStorage.setItem("_stationvisitstate", JSON.stringify(storedState));
    }

    updateStationVisitState(changes) {
        this.setStationVisitState({
            ...this.#stationVisitState,
            ...structuredClone(changes)
        });
    }

    #saveCurrentPosition() {
        if (this.#currentPosition === null) {
            localStorage.removeItem("_currentposition");
            return;
        }
        const stored = structuredClone(this.#currentPosition);
        stored.stationLonLatId = this.#toLonLatId(stored.statID);
        stored.goalStationLonLatId = this.#toLonLatId(stored.goalStatID);
        delete stored.statID;
        delete stored.goalStatID;
        localStorage.setItem("_currentposition", JSON.stringify(stored));
    }

    #load() {
        this.setPinnedStations(
            this.#readArray("_pinnedstations")
                .map(value => this.#toStationId(value))
                .filter(stationId => stationId != null)
        );
        this.#settings = this.#readSettings();
        this.#usesRemaining = this.#readUsesRemaining();
        this.#selectedOperator = this.#readSelectedOperator();
        this.#money = this.#readMoney();
        this.#spentOnAutoBoard = this.#readNonNegativeNumber("_spentonautoboard");
        this.#spentOnAutoExit = this.#readNonNegativeNumber("_spentonautoexit");
        this.#timeTravelled = this.#readTimeTravel();
        this.#timeDilatation = this.#readTimeDilatation();
        this.#energy = this.#readEnergy();
        this.#maxEnergy = this.#readMaxEnergy();
        this.#energySnapshot = this.#readEnergySnapshot();
        try {
            const sleepStatus = JSON.parse(localStorage.getItem("_sleepStatus"));
            if (sleepStatus !== null) this.setSleepStatus(sleepStatus);
        } catch {
            this.setSleepStatus({ phase: "awake" });
        }
        this.setDeliveryOrders(
            this.#readArray("_objednavky")
                .map(order => this.#deserializeDeliveryOrder(order))
                .filter(order => order != null)
        );
        this.#pinnedDeliveryIds = this.#readArray("_pinnedorders");
        this.setVisitedLines(this.#readArray("_visitedlines"));
        this.setCollectedDelayReasons(this.#readArray("_collecteddelayreasons"));
        this.setAutoExitStationId(this.#readAutoExitStationId());
        this.setStationVisitState(this.#readStationVisitState());

        const saved = localStorage.getItem("_currentposition");
        if (saved === null) {
            this.setAutoBoardSelection(null);
            this.setAutoExitStationId(null);
            return;
        }
        const position = JSON.parse(saved);
        position.hasConnection = false;
        delete position.iswifi;
        if (!("transporttype" in position)) position.transporttype = constants.TRANSPORT_TYPE.STATION;

        position.statID = this.#toStationId(position.stationLonLatId ?? position.statID);
        position.iwd = Array.isArray(position.iwd)
            ? position.iwd
                .map(Number)
                .filter(stationId =>
                    Number.isInteger(stationId) && this.#stations[stationId]
                )
                .slice(0, 5)
            : [];
        const hasCoordinateOrigin = (
            position.transporttype === constants.TRANSPORT_TYPE.WALKING
            || position.transporttype === constants.TRANSPORT_TYPE.FIELD
        )
            && Number.isFinite(position.coords?.lat)
            && Number.isFinite(position.coords?.lon)
            && position.iwd.length > 0;
        if (position.statID == null && !hasCoordinateOrigin) {
            this.setAutoBoardSelection(null);
            this.setAutoExitStationId(null);
            return;
        }

        const storedGoal = position.goalStationLonLatId ?? position.goalStatID;
        position.goalStatID = storedGoal == null
            ? position.statID
            : this.#toStationId(storedGoal);

        const hasWalkingGoal = position.transporttype === constants.TRANSPORT_TYPE.WALKING
            && Number.isFinite(position.goalCoords?.lat)
            && Number.isFinite(position.goalCoords?.lon);
        if (position.goalStatID == null
            && !hasWalkingGoal
            && position.transporttype !== constants.TRANSPORT_TYPE.FIELD) {
            position.goalStatID = position.statID;
            position.transporttype = constants.TRANSPORT_TYPE.STATION;
        }

        delete position.stationLonLatId;
        delete position.goalStationLonLatId;
        this.setCurrentPosition(position);
        this.setAutoBoardSelection(this.#readAutoBoardSelection());
    }

    #hasPlayerPositionChanged(previousPosition, nextPosition) {
        if (previousPosition === null || nextPosition === null) {
            return previousPosition !== nextPosition;
        }

        const positionFields = [
            "transporttype",
            "statID",
            "goalStatID",
            "lineID",
            "tripID",
            "day",
            "time"
        ];
        return positionFields.some(field => previousPosition[field] !== nextPosition[field]);
    }

    #readSettings() {
        try {
            const stored = localStorage.getItem("_settings");
            return stored === null ? { developer: false } : JSON.parse(stored);
        }
        catch {
            return { developer: false };
        }
    }

    #readTimeTravel() {
        const stored = Number.parseFloat(localStorage.getItem("_timetraveldelta"));
        return Number.isFinite(stored) ? stored : 0;
    }

    #readTimeDilatation() {
        const storedValue = localStorage.getItem("_timedilatation")
            ?? localStorage.getItem("_timeDilatation");
        const stored = Number.parseFloat(storedValue);
        return Number.isFinite(stored) && stored > 0 ? stored : 1;
    }

    #toLonLatId(stationReference) {
        if (stationReference == null) return null;
        const key = String(stationReference);
        if (this.#stationIdByLonLat[key] != null) return key;

        const stationId = Number(stationReference);
        return Number.isInteger(stationId)
            ? this.#stations[stationId]?.lonlat ?? null
            : null;
    }

    #toStationId(stationReference) {
        if (stationReference == null) return null;
        const key = String(stationReference);
        if (this.#stationIdByLonLat[key] != null) {
            return Number(this.#stationIdByLonLat[key]);
        }

        const stationId = Number(stationReference);
        return Number.isInteger(stationId) && this.#stations[stationId]
            ? stationId
            : null;
    }

    #getOrderStationLonLatId(station) {
        if (station == null) return null;
        return this.#toLonLatId(station.lonlat ?? station.id ?? station);
    }

    #deserializeDeliveryOrder(order) {
        const startReference = order.startStationLonLatId
            ?? order.start?.lonlat
            ?? order.start?.id
            ?? order.start;
        const endReference = order.endStationLonLatId
            ?? order.end?.lonlat
            ?? order.end?.id
            ?? order.end;
        const startId = this.#toStationId(startReference);
        const endId = this.#toStationId(endReference);
        if (startId == null || endId == null) return null;

        const runtimeOrder = structuredClone(order);
        runtimeOrder.start = this.#stations[startId];
        runtimeOrder.end = this.#stations[endId];
        delete runtimeOrder.startStationLonLatId;
        delete runtimeOrder.endStationLonLatId;
        return runtimeOrder;
    }

    #readAutoExitStationId() {
        try {
            const stored = localStorage.getItem("_autoexitstation");
            if (stored === null) return null;
            return this.#toStationId(JSON.parse(stored));
        }
        catch {
            return null;
        }
    }
    #readAutoBoardSelection() {
        try {
            const selection = JSON.parse(localStorage.getItem("_autoboardselection"));
            if (selection && typeof selection === "object") {
                const normalized = {
                    lineID: Number(selection.lineID),
                    tripID: Number(selection.tripID),
                    day: Number(selection.day),
                    stopIndex: selection.stopIndex == null
                        ? null
                        : Number(selection.stopIndex)
                };
                if (Number.isInteger(normalized.lineID)
                    && Number.isInteger(normalized.tripID)
                    && Number.isInteger(normalized.day)
                    && (normalized.stopIndex === null
                        || Number.isInteger(normalized.stopIndex))) {
                    return normalized;
                }
            }
        }
        catch {
            // Ignore invalid saved selections.
        }
        return null;
    }
    #readStationVisitState() {
        try {
            const stored = JSON.parse(localStorage.getItem("_stationvisitstate"));
            if (stored && typeof stored === "object") {
                const savedVisits = Array.isArray(stored.visitedStationLonLatIds)
                    ? stored.visitedStationLonLatIds
                    : stored.visitedStationIds;
                const stationReference = stored.stationLonLatId ?? stored.stationId;
                return {
                    stationId: this.#toStationId(stationReference),
                    enteredAt: stored.enteredAt ?? null,
                    previousLineId: stored.previousLineId ?? null,
                    previousTripId: stored.previousTripId ?? null,
                    visitedStationIds: this.#normalizeVisitedStationIds(savedVisits)
                };
            }
        }
        catch {
            // Fall back to the earlier visited-stations storage format.
        }

        return {
            stationId: null,
            enteredAt: null,
            previousLineId: null,
            previousTripId: null,
            visitedStationIds: this.#normalizeVisitedStationIds(
                this.#readArray("_visitedstations")
            )
        };
    }

    #normalizeVisitedStationIds(values) {
        if (!Array.isArray(values)) return [];

        const normalized = values
            .map(value => this.#toStationId(value))
            .filter(stationId => stationId != null);

        return [...new Set(normalized)];
    }

    #rebuildStationCollectionProgress() {
        const stationsByDistrict = {};
        const stationsByCountry = {};
        const stationsByCountryAndDistrict = {};
        this.#visitedStationIds.forEach(stationId => {
            const station = this.#stations[stationId];
            if (!station) return;
            const country = station.country;
            const district = station.district;
            if (district) {
                stationsByDistrict[district] = (stationsByDistrict[district] ?? 0) + 1;
            }
            if (!country) return;
            stationsByCountry[country] = (stationsByCountry[country] ?? 0) + 1;
            if (!district) return;
            if (!stationsByCountryAndDistrict[country]) {
                stationsByCountryAndDistrict[country] = {};
            }
            const districts = stationsByCountryAndDistrict[country];
            districts[district] = (districts[district] ?? 0) + 1;
        });
        this.#collectionProgress.stationsByDistrict = stationsByDistrict;
        this.#collectionProgress.stationsByCountry = stationsByCountry;
        this.#collectionProgress.stationsByCountryAndDistrict = stationsByCountryAndDistrict;
    }

    #rebuildLineCollectionProgress() {
        const linesByCompany = {};
        const linesByCompanyAndType = {};
        this.#visitedLineIds.forEach(lineId => {
            const line = this.#lines[lineId];
            if (!line?.company) return;
            linesByCompany[line.company] = (linesByCompany[line.company] ?? 0) + 1;
            if (!linesByCompanyAndType[line.company]) {
                linesByCompanyAndType[line.company] = {};
            }
            linesByCompanyAndType[line.company][line.type]
                = (linesByCompanyAndType[line.company][line.type] ?? 0) + 1;
        });
        this.#collectionProgress.linesByCompany = linesByCompany;
        this.#collectionProgress.linesByCompanyAndType = linesByCompanyAndType;
    }

    getLineType(lineId) {
        return this.#lines[lineId].type;
    }

    getLine(lineId) {
        return this.#lines[lineId];
    }

    #saveCollectionProgress() {
        localStorage.setItem("_collectionprogress", JSON.stringify(this.#collectionProgress));
    }

    #readArray(storageKey) {
        try {
            const stored = JSON.parse(localStorage.getItem(storageKey));
            return Array.isArray(stored) ? stored : [];
        }
        catch {
            return [];
        }
    }

    #readNonNegativeNumber(storageKey) {
        const stored = Number.parseFloat(localStorage.getItem(storageKey));
        return Number.isFinite(stored) && stored >= 0 ? stored : 0;
    }

    #readUsesRemaining() {
        const stored = this.#readArray("_usesremaining");
        return Array.from(
            { length: this.#operatorCount },
            (_, index) => Number.isInteger(stored[index])
                && stored[index] >= 0
                ? stored[index]
                : 0
        );
    }

    #readSelectedOperator() {
        const stored = Number.parseInt(
            localStorage.getItem("_selectedoperator"),
            10
        );
        return Number.isInteger(stored)
            && stored >= 0
            && stored <= this.#operatorCount
            ? stored
            : 0;
    }

    #readMoney() {
        const stored = parseInt(localStorage.getItem("_money"), 10);
        return Number.isNaN(stored) ? 0 : stored;
    }

    changeTransportType(n){
        if (n !== this.getCurrentPosition().transporttype){
            this.updateCurrentPosition({transporttype: n});
        }
    }
}

import * as groupService from '../services/group.service.js';
import * as expenseService from '../services/expense.service.js';
import * as balanceService from '../services/balance.service.js';
import * as settlementService from '../services/settlement.service.js';
import { ForbiddenError } from '../errors/AppError.js';

export const getGroupPageData = async (groupId, userId, activeTab, query = {}) => {
    const [group, members] = await Promise.all([
        groupService.getGroupById(groupId),
        groupService.getMembers(groupId),
    ]);

    const currentMember = members.find(m => Number(m.user_id) === Number(userId));
    if (!currentMember) {
        throw new ForbiddenError('You are not a member of this group.');
    }

    const result = { group, members, currentMember };

    if (activeTab === 'expenses') {
        const { page = 1, limit = 10 } = query;
        const expenseData = await expenseService.listExpenses(groupId, { page, limit });
        // Batch-fetch splits for the current page of expenses (single query, no N+1).
        // Attached as expense.splits so the EJS template can embed them in data-* attributes.
        const splitsMap = await expenseService.getSplitsForExpenses(expenseData.expenses.map(e => e.id));
        result.expenses = expenseData.expenses.map(e => ({
            ...e,
            splits: splitsMap.get(Number(e.id)) || [],
        }));
        result.pagination = expenseData.pagination;
    }

    // Balances tab: net balance cards + zero-sum assertion already in service
    if (activeTab === 'balances') {
        const { balances } = await balanceService.getBalances(groupId);
        result.balances = balances;
    }

    // Suggestions tab: graph-algorithm debt-simplification output
    if (activeTab === 'suggestions') {
        const [{ balances }, { suggestions }] = await Promise.all([
            balanceService.getBalances(groupId),
            balanceService.getSettlementSuggestions(groupId),
        ]);
        result.balances = balances;
        result.suggestions = suggestions;
    }

    // History tab: paginated list of immutable settlement records
    if (activeTab === 'history') {
        const { page = 1, limit = 10 } = query;
        const historyData = await settlementService.listSettlements(groupId, { page, limit });
        result.settlements = historyData.settlements;
        result.pagination = historyData.pagination;
    }

    return result;
};

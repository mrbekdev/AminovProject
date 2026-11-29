import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCashierReportDto } from './dto/create-cashier-report.dto';
import { UpdateCashierReportDto } from './dto/update-cashier-report.dto';

const SAFE_CASHIER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  username: true,
  role: true,
};

@Injectable()
export class CashierReportService {
  constructor(private prisma: PrismaService) { }

  async create(createCashierReportDto: CreateCashierReportDto) {
    return this.prisma.cashierReport.create({
      data: createCashierReportDto,
      include: {
        cashier: { select: SAFE_CASHIER_SELECT },
        branch: true,
      },
    });
  }

  async findAll(query: any = {}) {
    const { cashierId, branchId, startDate, endDate, limit = 100 } = query;

    const where: any = {};

    if (cashierId) {
      where.cashierId = parseInt(cashierId);
    }

    if (branchId) {
      where.branchId = parseInt(branchId);
    }

    if (startDate || endDate) {
      where.reportDate = {};
      if (startDate) {
        where.reportDate.gte = new Date(startDate);
      }
      if (endDate) {
        where.reportDate.lte = new Date(endDate);
      }
    }

    return this.prisma.cashierReport.findMany({
      where,
      include: {
        cashier: { select: SAFE_CASHIER_SELECT },
        branch: true,
      },
      orderBy: {
        reportDate: 'desc',
      },
      take: limit === 'all' ? undefined : parseInt(limit),
    });
  }

  async findOne(id: number) {
    return this.prisma.cashierReport.findUnique({
      where: { id },
      include: {
        cashier: { select: SAFE_CASHIER_SELECT },
        branch: true,
      },
    });
  }

  async update(id: number, updateCashierReportDto: UpdateCashierReportDto) {
    return this.prisma.cashierReport.update({
      where: { id },
      data: updateCashierReportDto,
      include: {
        cashier: { select: SAFE_CASHIER_SELECT },
        branch: true,
      },
    });
  }

  async remove(id: number) {
    return this.prisma.cashierReport.delete({
      where: { id },
    });
  }

  async getCashierReport(cashierId: number, branchId: number, startDate: Date, endDate: Date, role?: string) {
    const hasBranch = typeof branchId === 'number' && !Number.isNaN(branchId);
    return this.generateCashierReport(cashierId, hasBranch ? branchId : null, startDate, endDate, role);
  }

  private async generateCashierReport(
    cashierId: number,
    branchId: number | null,
    startDate: Date,
    endDate: Date,
    role?: string,
  ) {
    const userOrFilter: any[] = [
      { soldByUserId: cashierId },
      { userId: cashierId },
    ];
    if (String(role || '').toUpperCase() === 'WAREHOUSE') {
      userOrFilter.push(
        { soldBy: { role: 'WAREHOUSE' } },
        { user: { role: 'WAREHOUSE' } },
      );
    }

    const whereClause: any = {
      type: 'SALE',
      createdAt: {
        gte: startDate,
        lte: endDate,
      },
      AND: [
        {
          OR: userOrFilter,
        },
      ],
    };

    if (branchId != null) {
      whereClause.AND.push({
        OR: [
          { fromBranchId: branchId },
          { toBranchId: branchId },
        ],
      });
    }

    // Run all 4 independent queries in parallel
    const [transactions, dailyRepayments, creditRepayments, defectiveLogs] = await Promise.all([
      this.prisma.transaction.findMany({
        where: whereClause,
        select: {
          id: true,
          type: true,
          status: true,
          total: true,
          finalTotal: true,
          amountPaid: true,
          downPayment: true,
          description: true,
          paymentType: true,
          upfrontPaymentType: true,
          partnerName: true,
          createdAt: true,
          payments: {
            select: {
              id: true,
              amount: true,
              method: true,
            },
          },
          items: {
            select: {
              id: true,
              productId: true,
              quantity: true,
              price: true,
              sellingPrice: true,
              total: true,
              product: {
                select: {
                  id: true,
                  name: true,
                  model: true,
                  barcode: true,
                },
              },
            },
          },
          customer: {
            select: {
              id: true,
              fullName: true,
              phone: true,
            },
          },
          soldBy: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
              role: true,
            },
          },
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
              role: true,
            },
          },
          fromBranch: {
            select: { id: true, name: true },
          },
          toBranch: {
            select: { id: true, name: true },
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
      }),
      this.prisma.dailyRepayment.findMany({
        where: {
          paidByUserId: cashierId,
          ...(branchId != null ? { branchId } : {}),
          paidAt: {
            gte: startDate,
            lte: endDate,
          },
        },
        select: {
          id: true,
          amount: true,
          channel: true,
          paidAt: true,
          transactionId: true,
          paidByUserId: true,
          transaction: {
            select: {
              id: true,
              customer: { select: { id: true, fullName: true, phone: true } },
              soldBy: { select: { id: true, firstName: true, lastName: true, username: true } },
              user: { select: { id: true, firstName: true, lastName: true, username: true } },
            },
          },
          paidBy: {
            select: { id: true, firstName: true, lastName: true, username: true },
          },
        },
      }),
      this.prisma.creditRepayment.findMany({
        where: {
          paidByUserId: cashierId,
          ...(branchId != null ? { branchId } : {}),
          paidAt: {
            gte: startDate,
            lte: endDate,
          },
        },
        select: {
          id: true,
          scheduleId: true,
          amount: true,
          channel: true,
          month: true,
          paidAt: true,
          transactionId: true,
          paidByUserId: true,
          schedule: {
            select: { installmentType: true },
          },
          transaction: {
            select: {
              id: true,
              paymentType: true,
              partnerName: true,
              customer: { select: { id: true, fullName: true, phone: true } },
              soldBy: { select: { id: true, firstName: true, lastName: true, username: true } },
              user: { select: { id: true, firstName: true, lastName: true, username: true } },
            },
          },
          paidBy: {
            select: { id: true, firstName: true, lastName: true, username: true },
          },
        },
      }),
      this.prisma.defectiveLog.findMany({
        where: {
          OR: [
            { handledByUserId: cashierId },
            { userId: cashierId },
          ],
          ...(branchId != null ? { branchId } : {}),
          createdAt: {
            gte: startDate,
            lte: endDate,
          },
        },
      }),
    ]);

    // Preload return transactions in a single query (fixes N+1)
    const returnTxIds = defectiveLogs
      .filter((l) => String(l.actionType || '').toUpperCase() === 'RETURN' && l.transactionId)
      .map((l) => Number(l.transactionId));

    let returnTxsMap = new Map<number, any>();
    if (returnTxIds.length > 0) {
      try {
        const returnTxs = await this.prisma.transaction.findMany({
          where: { id: { in: returnTxIds } },
          select: {
            id: true,
            items: {
              select: { productId: true, price: true, sellingPrice: true },
            },
          },
        });
        returnTxsMap = new Map(returnTxs.map((t) => [t.id, t]));
      } catch (_) {}
    }

    // Calculate totals
    let cashTotal = 0;
    let cardTotal = 0;
    let terminalTotal = 0;
    let thirdPartyTotal = 0;
    let tovarTotal = 0;
    let uydanTotal = 0;
    let creditTotal = 0;
    let installmentTotal = 0;
    let upfrontTotal = 0;
    let upfrontCash = 0;
    let upfrontCard = 0;
    let upfrontTerminal = 0;
    let upfrontThird = 0;
    let soldQuantity = 0;
    let soldAmount = 0;
    let repaymentTotal = 0;
    let defectivePlus = 0;
    let defectiveMinus = 0;

    let partnerTotal = 0;
    const partnerBreakdown: Record<string, number> = {
      Ishonch: 0,
      Yuksalish: 0,
      'Bir zumda': 0,
      'Limit nasiya': 0,
      Hamroh: 0,
      Boshqa: 0,
    };

    // Process transactions
    for (const transaction of transactions as any[]) {
      const origItemTotal = (transaction.items || []).reduce(
        (s: number, it: any) => s + (Number(it.total) || (Number(it.price || it.sellingPrice || 0) * Number(it.quantity || 0)) || 0),
        0
      );
      const finalTotal = Math.max(Number(transaction.finalTotal || transaction.total || 0), origItemTotal);
      const amountPaid = Number(transaction.amountPaid || 0);
      const upfront = ['CREDIT', 'INSTALLMENT'].includes(transaction.paymentType || '') ? amountPaid : 0;

      const paymentsArr = Array.isArray(transaction.payments) ? transaction.payments : [];
      const hasSplitPayments = paymentsArr.length > 0;

      if (hasSplitPayments) {
        let splitSum = 0;
        for (const p of paymentsArr) {
          const amt = Number(p.amount || 0);
          if (!amt || Number.isNaN(amt)) continue;
          splitSum += amt;
          const m = String(p.method || '').toUpperCase().trim();

          if (['CREDIT', 'INSTALLMENT'].includes(transaction.paymentType || '')) {
            upfrontTotal += amt;
            if (m === 'CASH') upfrontCash += amt;
            else if (m === 'CARD') upfrontCard += amt;
            else if (m === 'THIRD_PARTY') upfrontThird += amt;
            else if (m === 'TERMINAL') upfrontTerminal += amt;
          } else {
            if (m === 'CASH') cashTotal += amt;
            else if (m === 'CARD') cardTotal += amt;
            else if (m === 'TERMINAL') terminalTotal += amt;
            else if (m === 'PARTNER') {
              partnerTotal += amt;
              const pName = transaction.partnerName || 'Boshqa';
              if (partnerBreakdown[pName] !== undefined) partnerBreakdown[pName] += amt;
              else partnerBreakdown.Boshqa += amt;
            }
            else if (m === 'THIRD_PARTY') thirdPartyTotal += amt;
            else if (m === 'TOVAR') tovarTotal += amt;
            else if (m === 'UYDAN') uydanTotal += amt;
            else if (m === 'INSTALLMENT') installmentTotal += amt;
          }
        }
        if (splitSum === 0 && finalTotal > 0) {
          const pType = String(transaction.paymentType || '').toUpperCase().trim();
          if (pType === 'CASH') cashTotal += finalTotal;
          else if (pType === 'CARD') cardTotal += finalTotal;
          else if (pType === 'TERMINAL') terminalTotal += finalTotal;
          else if (pType === 'PARTNER') partnerTotal += finalTotal;
          else if (pType === 'THIRD_PARTY') thirdPartyTotal += finalTotal;
          else if (pType === 'TOVAR') tovarTotal += finalTotal;
          else if (pType === 'UYDAN') uydanTotal += finalTotal;
        }
      } else {
        const pType = String(transaction.paymentType || '').toUpperCase().trim();
        switch (pType) {
          case 'CASH':
            cashTotal += finalTotal;
            break;
          case 'CARD':
            cardTotal += finalTotal;
            break;
          case 'TERMINAL':
            terminalTotal += finalTotal;
            break;
          case 'PARTNER':
            partnerTotal += finalTotal;
            const pName = transaction.partnerName || 'Boshqa';
            if (partnerBreakdown[pName] !== undefined) partnerBreakdown[pName] += finalTotal;
            else partnerBreakdown.Boshqa += finalTotal;
            break;
          case 'THIRD_PARTY':
            thirdPartyTotal += finalTotal;
            break;
          case 'TOVAR':
            tovarTotal += finalTotal;
            break;
          case 'UYDAN':
            uydanTotal += finalTotal;
            break;
          case 'CREDIT':
          case 'INSTALLMENT': {
            const upfrontType = String(transaction.upfrontPaymentType || 'CASH').toUpperCase();
            upfrontTotal += upfront;
            if (upfrontType === 'CASH') upfrontCash += upfront;
            else if (upfrontType === 'CARD') upfrontCard += upfront;
            else if (upfrontType === 'TERMINAL') upfrontTerminal += upfront;
            else if (upfrontType === 'THIRD_PARTY') upfrontThird += upfront;
            break;
          }
        }
      }

      if (transaction.paymentType === 'CREDIT') creditTotal += finalTotal;
      if (transaction.paymentType === 'INSTALLMENT') installmentTotal += finalTotal;

      // Calculate sold quantity and amount
      for (const item of transaction.items) {
        soldQuantity += Number(item.quantity || 0);
        soldAmount += Number(item.total || 0);
      }
    }

    const seenRepayments = new Set<string>();
    const mappedRepayments: any[] = [];

    // Process daily repayments
    for (const repayment of dailyRepayments) {
      const amt = Number(repayment.amount || 0);
      if (!amt) continue;
      const repayKey = `${repayment.transactionId}:${amt}:${new Date(repayment.paidAt).toISOString()}`;
      if (seenRepayments.has(repayKey)) continue;
      seenRepayments.add(repayKey);

      repaymentTotal += amt;
      mappedRepayments.push({
        id: repayment.id,
        scheduleId: `daily-${repayment.id}`,
        transactionId: repayment.transactionId,
        amount: amt,
        channel: (repayment.channel || 'CASH').toUpperCase(),
        month: 'Кунлик',
        paidAt: repayment.paidAt,
        customer: repayment.transaction?.customer || null,
        paidBy: repayment.paidBy || { id: repayment.paidByUserId },
        soldBy: repayment.transaction?.soldBy || null,
      });
    }

    // Process credit repayments
    for (const repayment of creditRepayments as any[]) {
      const amt = Number(repayment.amount || 0);
      if (!amt) continue;
      const repayKey = `${repayment.transactionId}:${amt}:${new Date(repayment.paidAt).toISOString()}`;
      if (seenRepayments.has(repayKey)) continue;
      seenRepayments.add(repayKey);

      const isPartner = (repayment.transaction?.paymentType === 'PARTNER') || (repayment.month === 'Ҳамкор тўлови');
      const isInst = !isPartner && (
        (repayment.transaction?.paymentType === 'INSTALLMENT') ||
        (repayment.schedule?.installmentType === 'INSTALLMENT') ||
        (repayment.month === 'Бўлиб тўлаш')
      );

      repaymentTotal += amt;
      mappedRepayments.push({
        id: repayment.id,
        scheduleId: repayment.scheduleId || `credit-${repayment.id}`,
        transactionId: repayment.transactionId,
        amount: amt,
        channel: (repayment.channel || 'CASH').toUpperCase(),
        month: isPartner ? `Ҳамкор (${repayment.transaction?.partnerName || 'Ҳамкор'})` : (isInst ? 'Бўлиб тўлаш' : (repayment.month || '-')),
        isInstallment: isInst,
        isPartner,
        paymentType: repayment.transaction?.paymentType,
        paidAt: repayment.paidAt,
        customer: repayment.transaction?.customer || (repayment.transaction?.partnerName ? { fullName: `Ҳамкор: ${repayment.transaction.partnerName}` } : null),
        paidBy: repayment.paidBy || { id: repayment.paidByUserId },
        soldBy: repayment.transaction?.soldBy || null,
      });
    }

    // Process defective logs
    const defectiveReturns: any[] = [];
    for (const log of defectiveLogs) {
      const raw = Number(log.cashAmount ?? 0) || 0;
      const dir = String(log.cashAdjustmentDirection || '').toUpperCase();
      const isReturn = String(log.actionType || '').toUpperCase() === 'RETURN';
      let signed = dir === 'MINUS' ? -Math.abs(raw) : dir === 'PLUS' ? Math.abs(raw) : (isReturn && raw > 0 ? -Math.abs(raw) : raw);
      if ((Number.isNaN(signed) ? 0 : signed) === 0 && isReturn) {
        const txId = log.transactionId ? Number(log.transactionId) : null;
        if (txId) {
          const tx = returnTxsMap.get(txId);
          if (tx && Array.isArray(tx.items)) {
            const it = tx.items.find((ii: any) => Number(ii.productId) === Number(log.productId));
            const unit = Number((it?.sellingPrice ?? it?.price) || 0);
            const qty = Number(log.quantity || 0);
            if (unit > 0 && qty > 0) {
              signed = -Math.abs(unit * qty);
            }
          }
        }
      }
      if (Number.isNaN(signed)) signed = 0;
      if (signed > 0) {
        defectivePlus += signed;
      } else if (signed < 0) {
        defectiveMinus += Math.abs(signed);
        if (isReturn) {
          defectiveReturns.push({
            id: log.id,
            createdAt: log.createdAt,
            amount: Math.abs(signed),
            transactionId: log.transactionId ? Number(log.transactionId) : null,
            productId: log.productId,
            quantity: log.quantity,
          });
        }
      }
    }

    const formatUserName = (u: any) =>
      u ? (`${u.firstName || ''} ${u.lastName || ''}`.trim() || u.username || '') : '';

    const enrichedTransactions = (transactions as any[]).map((t) => ({
      ...t,
      soldByName: formatUserName(t.soldBy) || formatUserName(t.user) || '-',
    }));

    const reportDataEnriched: any = {
      cashierId,
      reportDate: startDate,
      cashTotal,
      cardTotal,
      terminalTotal,
      partnerTotal,
      partnerBreakdown,
      thirdPartyTotal,
      tovarTotal,
      uydanTotal,
      creditTotal,
      installmentTotal,
      upfrontTotal,
      upfrontCash,
      upfrontCard,
      upfrontTerminal,
      upfrontThird,
      soldQuantity,
      soldAmount,
      repaymentTotal,
      defectivePlus,
      defectiveMinus,
      defectiveReturns,
      repayments: mappedRepayments,
      transactions: enrichedTransactions,
    };

    if (branchId != null) {
      const reportDataDb = {
        cashierId,
        branchId,
        reportDate: startDate,
        cashTotal,
        cardTotal: cardTotal + terminalTotal,
        creditTotal,
        installmentTotal,
        upfrontTotal,
        upfrontCash,
        upfrontCard: upfrontCard + upfrontTerminal,
        soldQuantity,
        soldAmount,
        repaymentTotal,
        defectivePlus,
        defectiveMinus,
      };

      // Persist report asynchronously so GET response is not delayed by DB write lock
      this.prisma.cashierReport.upsert({
        where: {
          cashierId_branchId_reportDate: {
            cashierId,
            branchId,
            reportDate: startDate,
          },
        },
        update: reportDataDb,
        create: reportDataDb,
      }).catch(() => {});
    }

    return {
      id: 0,
      ...reportDataEnriched,
      cashier: null,
      branch: null,
    } as any;
  }
}

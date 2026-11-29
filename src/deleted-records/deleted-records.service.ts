import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DeletedRecordsService {
  constructor(private readonly prisma: PrismaService) {}

  async createLog(data: {
    entityType: 'PRODUCT' | 'TRANSACTION' | string;
    entityId?: number;
    title: string;
    details: any;
    deletedById?: number;
    deletedByName?: string;
    branchId?: number;
    reason?: string;
  }) {
    return this.prisma.deletedRecord.create({
      data: {
        entityType: data.entityType,
        entityId: data.entityId,
        title: data.title,
        details: data.details,
        deletedById: data.deletedById || null,
        deletedByName: data.deletedByName || 'Admin',
        branchId: data.branchId || null,
        reason: data.reason || null,
      },
    });
  }

  async findAll(query: {
    entityType?: string;
    branchId?: number;
    search?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
  }) {
    const { entityType, branchId, search, startDate, endDate, page, limit } = query || {};

    const baseWhere: any = {};

    if (branchId) {
      baseWhere.branchId = Number(branchId);
    }

    if (startDate || endDate) {
      baseWhere.createdAt = {};
      if (startDate) {
        baseWhere.createdAt.gte = new Date(startDate);
      }
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        baseWhere.createdAt.lte = end;
      }
    }

    if (search && search.trim()) {
      baseWhere.OR = [
        { title: { contains: search.trim(), mode: 'insensitive' } },
        { deletedByName: { contains: search.trim(), mode: 'insensitive' } },
        { reason: { contains: search.trim(), mode: 'insensitive' } },
      ];
    }

    const where: any = { ...baseWhere };
    if (entityType && entityType !== 'ALL') {
      where.entityType = entityType;
    }

    const isPaginated = (page !== undefined && !Number.isNaN(page)) || (limit !== undefined && !Number.isNaN(limit));
    const parsedLimit = isPaginated ? Math.min(200, Math.max(1, Number(limit || 50))) : undefined;
    const parsedPage = isPaginated ? Math.max(1, Number(page || 1)) : 1;

    if (!isPaginated) {
      return this.prisma.deletedRecord.findMany({
        where,
        include: {
          deletedBy: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
              role: true,
            },
          },
          branch: {
            select: {
              id: true,
              name: true,
            },
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
      });
    }

    const [records, total, groupedCounts, repaymentRows] = await Promise.all([
      this.prisma.deletedRecord.findMany({
        where,
        skip: (parsedPage - 1) * (parsedLimit || 50),
        take: parsedLimit,
        include: {
          deletedBy: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
              role: true,
            },
          },
          branch: {
            select: {
              id: true,
              name: true,
            },
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
      }),
      this.prisma.deletedRecord.count({ where }),
      this.prisma.deletedRecord.groupBy({
        by: ['entityType'],
        where: baseWhere,
        _count: { _all: true },
      }),
      this.prisma.deletedRecord.findMany({
        where: {
          ...baseWhere,
          entityType: { in: ['REPAYMENT', 'DEBT_PAYMENT'] },
        },
        select: { details: true },
      }),
    ]);

    let allTotal = 0;
    let repaymentsCount = 0;
    let productsCount = 0;
    let transactionsCount = 0;

    for (const g of groupedCounts) {
      const cnt = g._count._all;
      allTotal += cnt;
      if (g.entityType === 'REPAYMENT' || g.entityType === 'DEBT_PAYMENT') {
        repaymentsCount += cnt;
      } else if (g.entityType === 'PRODUCT') {
        productsCount += cnt;
      } else if (g.entityType === 'TRANSACTION') {
        transactionsCount += cnt;
      }
    }

    const repaymentsTotalSum = repaymentRows.reduce(
      (sum, r: any) => sum + Number(r.details?.amount || 0),
      0,
    );

    return {
      records,
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total,
        pages: Math.max(1, Math.ceil(total / (parsedLimit || 50))),
      },
      stats: {
        total: allTotal,
        repaymentsCount,
        repaymentsTotalSum,
        productsCount,
        transactionsCount,
      },
    };
  }

  async findOne(id: number) {
    const record = await this.prisma.deletedRecord.findUnique({
      where: { id },
      include: {
        deletedBy: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            username: true,
            role: true,
          },
        },
        branch: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    if (!record) {
      throw new NotFoundException('Ўчирилган ёзув топилмади');
    }

    return record;
  }
}

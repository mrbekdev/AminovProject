import { Injectable, NotFoundException, ConflictException, ForbiddenException } from '@nestjs/common';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { PrismaService } from '../prisma/prisma.service';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';

type UserWithBranches = {
  id: number;
  username: string;
  role: string;
  branchId?: number;
  allowedBranches: { branch: { id: number; name: string } }[];
  [key: string]: any;
};

@Injectable()
export class UserService {
  constructor(private prisma: PrismaService) { }

  async create(createUserDto: CreateUserDto) {
    const { allowedBranches, workStartTime, workEndTime, workShift, ...userData } = createUserDto;
    const hashedPassword = await bcrypt.hash(userData.password, 10);
    
    const data: any = {
      ...userData,
      password: hashedPassword,
      workStartTime,
      workEndTime,
      workShift: workShift || 'DAY',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // Check for existing users by username (case-insensitive)
    if (userData.username) {
      const cleanUsername = userData.username.trim();
      const existingUsers = await this.prisma.user.findMany({
        where: {
          username: {
            equals: cleanUsername,
            mode: 'insensitive',
          },
        },
      });

      if (existingUsers.length > 0) {
        // If any existing user is ACTIVE -> conflict
        const activeUser = existingUsers.find(u => u.status === 'ACTIVE');
        if (activeUser) {
          throw new ConflictException('Username already exists and is ACTIVE');
        }

        // All matches are DELETED or INACTIVE. Suffix them to free up unique identifier constraints.
        for (const deletedUser of existingUsers) {
          const timestamp = Date.now();
          if (!deletedUser.username.includes('_deleted_')) {
            await this.prisma.user.update({
              where: { id: deletedUser.id },
              data: {
                username: `${deletedUser.username}_deleted_${timestamp}_${deletedUser.id}`,
              },
            });
          }
        }
      }
    }

    // Always handle allowedBranches for all roles
    let finalAllowedBranches = allowedBranches || [];
    if (finalAllowedBranches.length === 0) {
      if (userData.branchId) {
        finalAllowedBranches = [userData.branchId];
      } else {
        const allBranches = await this.prisma.branch.findMany({
          where: { status: 'ACTIVE' },
          select: { id: true }
        });
        finalAllowedBranches = allBranches.map(b => b.id);
      }
    }

    data.allowedBranches = {
      create: finalAllowedBranches.map(branchId => ({
        branch: { connect: { id: branchId } }
      }))
    };
    
    // For MARKETING role, don't set a primary branchId
    if (userData.role === 'MARKETING') {
      delete data.branchId;
    }

    return this.prisma.user.create({
      data,
      include: {
        branch: true,
        allowedBranches: {
          include: {
            branch: true
          }
        }
      }
    });
  }

  async findAll(skip: number, take: number, role?: string, branchId?: number, light = false) {
    const where: any = {
      status: {
        not: 'DELETED',
      },
    };
    if (role) {
      where.role = role;
    }
    if (branchId) {
      where.branchId = branchId;
    }
    if (light) {
      return this.prisma.user.findMany({
        skip,
        take,
        where,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          username: true,
          phone: true,
          role: true,
          status: true,
          branchId: true,
          isHidden: true,
        },
        orderBy: { id: 'asc' },
      });
    }
    return this.prisma.user.findMany({
      skip,
      take,
      where,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        phone: true,
        username: true,
        role: true,
        branchId: true,
        storeId: true,
        status: true,
        workStartTime: true,
        workEndTime: true,
        workShift: true,
        position: true,
        monthlySalary: true,
        passportSeries: true,
        jshshir: true,
        birthDate: true,
        isHidden: true,
        createdAt: true,
        updatedAt: true,
        branch: true,
        allowedBranches: {
          include: {
            branch: true
          }
        }
      },
    });
  }

  async findOne(id: number) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { 
        branch: true,
        faceTemplates: true,
        allowedBranches: {
          include: {
            branch: true
          }
        }
      },
    });

    if (!user || user.status === 'DELETED') {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async update(id: number, updateUserDto: UpdateUserDto) {
    const { allowedBranches, workStartTime, workEndTime, workShift, ...userData } = updateUserDto;
    const data: any = { ...userData, updatedAt: new Date() };
    
    if (userData.password) {
      data.password = await bcrypt.hash(userData.password, 10);
    }

    // Update working hours if provided
    if (workStartTime) data.workStartTime = workStartTime;
    if (workEndTime) data.workEndTime = workEndTime;
    if (workShift) data.workShift = workShift;

    if (allowedBranches !== undefined) {
      // Delete existing allowed branches
      await this.prisma.userBranchAccess.deleteMany({
        where: { userId: id }
      });

      let finalAllowedBranches = allowedBranches;
      if (finalAllowedBranches.length === 0) {
        if (userData.branchId) {
          finalAllowedBranches = [userData.branchId];
        } else if (userData.role === 'ADMIN' || userData.role === 'BIGADMIN') {
          const allBranches = await this.prisma.branch.findMany({
            where: { status: 'ACTIVE' },
            select: { id: true }
          });
          finalAllowedBranches = allBranches.map(b => b.id);
        }
      }

      data.allowedBranches = {
        create: finalAllowedBranches.map(branchId => ({
          branch: { connect: { id: branchId } }
        }))
      };
    }
    
    if (userData.role === 'MARKETING') {
      delete data.branchId;
    }

    // Convert string role to enum value
    const roleEnum = userData.role as UserRole;

    // Build update data object, only including defined values
    const updateData: any = {
      updatedAt: new Date(),
    };

    if (userData.firstName !== undefined) updateData.firstName = userData.firstName;
    if (userData.lastName !== undefined) updateData.lastName = userData.lastName;
    if (userData.username !== undefined) updateData.username = userData.username;
    if (userData.phone !== undefined) updateData.phone = userData.phone;
    if (userData.role !== undefined) updateData.role = roleEnum;
    if (userData.isActive !== undefined) updateData.status = userData.isActive ? 'ACTIVE' : 'DELETED';
    if (workStartTime !== undefined) updateData.workStartTime = workStartTime;
    if (workEndTime !== undefined) updateData.workEndTime = workEndTime;
    if (workShift !== undefined) updateData.workShift = workShift;
    if (userData.branchId !== undefined && userData.role !== 'MARKETING') updateData.branchId = userData.branchId;
    if (userData.passportSeries !== undefined) updateData.passportSeries = userData.passportSeries;
    if (userData.jshshir !== undefined) updateData.jshshir = userData.jshshir;
    if (userData.birthDate !== undefined) updateData.birthDate = userData.birthDate;
    if (userData.passportFront !== undefined) updateData.passportFront = userData.passportFront;
    if (userData.passportBack !== undefined) updateData.passportBack = userData.passportBack;
    if (userData.position !== undefined) updateData.position = userData.position;
    if (userData.isHidden !== undefined) updateData.isHidden = userData.isHidden;
    if (data.password) updateData.password = data.password;

    if (userData.username) {
      const cleanUsername = userData.username.trim();
      const conflicts = await this.prisma.user.findMany({
        where: {
          username: {
            equals: cleanUsername,
            mode: 'insensitive',
          },
          id: { not: id },
        },
      });

      if (conflicts.length > 0) {
        const activeConflict = conflicts.find(u => u.status === 'ACTIVE');
        if (activeConflict) {
          throw new ConflictException('Username already taken by another ACTIVE user');
        }

        // Rename non-active matching users to free up constraint
        for (const oldUser of conflicts) {
          const timestamp = Date.now();
          if (!oldUser.username.includes('_deleted_')) {
            await this.prisma.user.update({
              where: { id: oldUser.id },
              data: {
                username: `${oldUser.username}_deleted_${timestamp}_${oldUser.id}`,
              },
            });
          }
        }
      }
    }

    if (userData.isActive === false) {
      const targetUser = await this.prisma.user.findUnique({ where: { id } });
      if (targetUser && !targetUser.username.includes('_deleted_')) {
        const timestamp = Date.now();
        updateData.username = `${targetUser.username}_deleted_${timestamp}_${id}`;
        if (targetUser.phone) {
          updateData.phone = `${targetUser.phone}_deleted_${timestamp}_${id}`;
        }
      }
    }

    return this.prisma.user.update({
      where: { id },
      data: updateData
    });
  }

  async remove(id: number, actorUserId?: number) {
    if (actorUserId) {
      const actor = await this.prisma.user.findUnique({ where: { id: actorUserId } });
      if (actor && actor.role !== 'BIGADMIN') {
        const setting = await this.prisma.systemSetting.findUnique({ where: { id: 1 } });
        if (setting && !setting.adminAllowDeleteEmployee) {
          throw new ForbiddenException('Ходимларни ўчириш BigAdmin томонидан чекланган.');
        }
      }
    }
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    
    const timestamp = Date.now();
    await this.prisma.faceTemplate.deleteMany({
      where: { userId: id },
    });
    return this.prisma.user.update({
      where: { id },
      data: { 
        status: 'DELETED', 
        passportFront: null,
        passportBack: null,
        username: `${user.username}_deleted_${timestamp}_${id}`,
        phone: user.phone ? `${user.phone}_deleted_${timestamp}_${id}` : null,
        updatedAt: new Date() 
      },
    });
  }

  async findByUsername(username: string) {
    const user = await this.prisma.user.findFirst({ 
      where: { 
        username,
        status: 'ACTIVE'
      },
      include: {
        branch: true,
        allowedBranches: {
          include: {
            branch: true
          }
        }
      }
    });
    return user;
  }

  async getUserWithBranches(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        branch: true,
        allowedBranches: {
          include: {
            branch: true
          }
        }
      }
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async checkUsernameExists(username: string, excludeUserId?: number) {
    const existingUser = await this.prisma.user.findFirst({
      where: { 
        username,
        status: 'ACTIVE'
      },
      select: { id: true }
    });
    
    if (!existingUser) return false;
    
    // If we're checking for an existing user (edit mode), it's okay if the username belongs to that user
    if (excludeUserId && existingUser.id === excludeUserId) {
      return false;
    }
    
    return true;
  }

  async getUserDashboardStats(userId: number, startDate: string, endDate: string, userRole: string, branchId?: number) {
    const start = new Date(startDate);
    start.setHours(0, 0, 0, 0);
    const end = new Date(endDate);
    end.setHours(23, 59, 59, 999);

    const mappedBonuses = await this.prisma.bonus.findMany({
      where: {
        userId: userId,
        createdAt: { gte: start, lte: end }
      },
      orderBy: { createdAt: 'desc' }
    });

    const transactionWhere: any = {
      AND: [
        {
          OR: [
            { soldByUserId: userId },
            { userId: userId }
          ]
        }
      ],
      createdAt: { gte: start, lte: end }
    };

    if (!['ADMIN', 'BIGADMIN'].includes(userRole) && branchId) {
      transactionWhere.AND.push({
        OR: [
          { fromBranchId: Number(branchId) },
          { toBranchId: Number(branchId) }
        ]
      });
    }

    const userTransactions = await this.prisma.transaction.findMany({
      where: transactionWhere,
      include: {
        customer: true,
        items: true,
        bonuses: true
      }
    });

    const totalSales = userTransactions.reduce((sum, tx) => sum + (tx.finalTotal || 0), 0);
    const transactionBonuses = userTransactions.reduce((sum, tx) => sum + (tx.bonuses ? tx.bonuses.reduce((s, b) => s + b.amount, 0) : 0), 0);
    
    const rawExtraProfit = userTransactions.reduce((sum, tx) => {
      const ep = tx.extraProfit || 0;
      const maxAllowed = Math.abs(tx.finalTotal || 0);
      const safeEp = maxAllowed > 0 && Math.abs(ep) > maxAllowed * 10 ? 0 : ep;
      return sum + safeEp;
    }, 0);

    const totalMonthlyBonuses = mappedBonuses.reduce((sum, b) => sum + (b.amount || 0), 0);
    const totalSofOrtiqcha = mappedBonuses.reduce((sum, b) => {
      if (b.reason === 'SALES_BONUS' && b.description) {
        const match = b.description.match(/Sof ortiqcha:\s*([\d,]+)/);
        return match ? sum + parseInt(match[1].replace(/,/g, ''), 10) : sum;
      }
      return sum;
    }, 0);

    const totalNetBonuses = mappedBonuses.reduce((sum, b) => sum + (b.amount || 0), 0);
    const totalPositiveBonuses = mappedBonuses.filter(b => (b.amount || 0) > 0).reduce((sum, b) => sum + (b.amount || 0), 0);
    const totalPenalties = mappedBonuses.filter(b => (b.amount || 0) < 0).reduce((sum, b) => sum + (b.amount || 0), 0);
    const totalProfit = rawExtraProfit;

    const bonusProducts = await this.prisma.transactionBonusProduct.findMany({
      where: {
        transaction: transactionWhere
      },
      include: {
        transaction: {
          select: {
            id: true,
            createdAt: true,
            total: true
          }
        },
        product: true
      },
      orderBy: {
        transaction: {
          createdAt: 'desc'
        }
      }
    });

    const bonusProductsValue = bonusProducts.reduce((sum, bp) => {
      const price = Number((bp as any).price || (bp as any).product?.price || 0);
      const quantity = Number(bp.quantity || 1);
      return sum + (price * quantity);
    }, 0);

    const totalBonuses = totalMonthlyBonuses + bonusProductsValue;

    const exchangeRateRecord = await this.prisma.currencyExchangeRate.findFirst({
      orderBy: { createdAt: 'desc' }
    });
    const exchangeRate = exchangeRateRecord ? exchangeRateRecord.rate : 12500;

    const salesData = userTransactions.map(tx => ({
      id: tx.id,
      userId: tx.soldByUserId || tx.userId,
      branchId: tx.fromBranchId || tx.toBranchId || branchId,
      customerName: tx.customer ? (tx.customer.fullName || "Noma'lum") : "Noma'lum",
      totalInSom: tx.finalTotal,
      total: tx.finalTotal / exchangeRate,
      paymentType: tx.paymentType,
      createdAt: tx.createdAt,
      items: tx.items || []
    }));

    const summary: any = {
      [userId]: {
        totalSales: 0,
        totalSalesInSom: 0,
        transactionCount: 0,
        cashSales: 0,
        cardSales: 0,
        creditSales: 0,
        branches: new Set<number>()
      }
    };

    salesData.forEach(sale => {
      const uid = String(sale.userId || userId);
      if (!summary[uid]) {
        summary[uid] = { totalSales: 0, totalSalesInSom: 0, transactionCount: 0, cashSales: 0, cardSales: 0, creditSales: 0, branches: new Set() };
      }
      summary[uid].totalSales += sale.total || 0;
      summary[uid].totalSalesInSom += sale.totalInSom || 0;
      summary[uid].transactionCount += 1;
      if (sale.branchId) summary[uid].branches.add(sale.branchId as number);
      if (sale.paymentType === 'CASH') summary[uid].cashSales += sale.total || 0;
      else if (sale.paymentType === 'CARD') summary[uid].cardSales += sale.total || 0;
      else if (['CREDIT', 'INSTALLMENT'].includes(sale.paymentType as string)) summary[uid].creditSales += sale.total || 0;
    });

    const earningsSummary: any = {};
    Object.keys(summary).forEach(uid => {
      earningsSummary[uid] = { ...summary[uid], branches: Array.from(summary[uid].branches) };
    });

    return {
      monthlyStats: {
        totalSales,
        transactionBonuses,
        bonusProductsValue,
        totalBonuses,
        totalNetBonuses,
        totalPositiveBonuses,
        totalPenalties,
        totalMonthlyBonuses,
        totalExtraProfit: rawExtraProfit,
        totalSofOrtiqcha,
        totalProfit
      },
      salesData,
      userBonusProducts: bonusProducts,
      earningsSummary,
      bonuses: mappedBonuses
    };
  }
}
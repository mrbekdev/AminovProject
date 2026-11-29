import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req, Res, UseGuards, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { AttendanceService } from './attendance.service';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { PrismaService } from '../prisma/prisma.service';

@Controller()
export class AttendanceController {
  constructor(
    private readonly attendanceService: AttendanceService,
    private readonly prisma: PrismaService,
  ) {}

  // ===== Express Kiosk Scan =====
  @Post('attendance/express-scan')
  expressScan(@Body() body: any) {
    return this.attendanceService.expressScan(body);
  }

  // ===== Diagnostic Camera / GPS Test Endpoint =====
  @Post('camera-gps-test')
  cameraGpsTest(@Body() body: any, @UploadedFiles() files?: any) {
    return {
      status: 'ok',
      message: 'Camera and GPS diagnostic data received successfully',
      receivedAt: new Date().toISOString(),
      gps: {
        latitude: body.latitude,
        longitude: body.longitude,
        accuracy: body.accuracy,
      },
      hasPhoto: Boolean(body.photo || body.image_base64 || (files && files.length)),
      userAgent: body.userAgent || 'Unknown',
    };
  }

  // ===== Kiosk Employees List =====
  @Get('attendance/kiosk-employees')
  getKioskEmployees() {
    return this.attendanceService.getKioskEmployees();
  }

  // ===== Audit Logs =====
  @Get('attendance/all-logs')
  getAllLogs(@Query() query: any) {
    return this.attendanceService.getAllLogs(query);
  }

  // ===== Logged Employee Attendance History =====
  @Get('attendance/my-history')
  getMyHistory(@Req() req: any) {
    const userId = req.user?.id || 1;
    return this.attendanceService.getMyHistory(userId);
  }

  // ===== Admin Dashboard Stats =====
  @Get('dashboard/admin')
  getAdminDashboard(@Query() query: any) {
    return this.attendanceService.getAdminDashboard(query);
  }

  // ===== Employee Dashboard Stats =====
  @Get('dashboard/employee')
  getEmployeeDashboard(@Req() req: any) {
    const userId = req.user?.id || 1;
    return this.attendanceService.getEmployeeDashboard(userId);
  }

  // ===== Departments List =====
  @Get('departments')
  getDepartments() {
    return [
      { id: 'ADMIN', name: 'Маъмурият' },
      { id: 'MARKETING', name: 'Савдо зали' },
      { id: 'CASHIER', name: 'Касса бўлими' },
      { id: 'WAREHOUSE', name: 'Омборхона' },
      { id: 'HISOBCHI', name: 'Бухгалтерия' },
      { id: 'AUDITOR', name: 'Доставка' },
      { id: 'OPERATOR', name: 'Оператор' },
      { id: 'DEBTCASHIER', name: 'Насия касса' },
      { id: 'NAZORATCHI', name: 'Назорат' },
    ];
  }

  // ===== Reports Data =====
  @Get('reports/data')
  getReportData(@Query() query: any) {
    return this.attendanceService.getReportData(query);
  }

  @Get('reports/export/:format')
  exportReport(@Param('format') format: string, @Res() res: Response) {
    const csvContent = 'xodim,sana,check_in,check_out,status\nAdmin,2026-08-31,09:00,18:00,PRESENT';
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="davomat_report.${format === 'excel' ? 'csv' : format}"`);
    return res.send(csvContent);
  }

  // ===== Employees Endpoints (linked directly to User) =====
  @Get('employees')
  async getEmployees(@Query() query: any) {
    const where: any = { status: 'ACTIVE', role: { not: 'BIGADMIN' } };
    if (query.store_id && query.store_id !== 'ALL') {
      where.storeId = parseInt(query.store_id);
    }
    const users = await this.prisma.user.findMany({
      where,
      select: {
        id: true,
        username: true,
        firstName: true,
        lastName: true,
        phone: true,
        position: true,
        role: true,
        monthlySalary: true,
        workStartTime: true,
        workEndTime: true,
        storeId: true,
        branchId: true,
        birthDate: true,
        passportSeries: true,
        jshshir: true,
        isHidden: true,
        branch: { select: { id: true, name: true } },
        store: { select: { id: true, storeName: true } },
        _count: {
          select: {
            faceTemplates: true,
          },
        },
        faceTemplates: {
          take: 1,
          select: {
            id: true,
            imageUrl: true,
          },
        },
      },
      orderBy: { firstName: 'asc' },
    });

    return users.map(u => {
      const faceCount = u._count?.faceTemplates ?? u.faceTemplates.length;
      const firstFace = u.faceTemplates[0];
      const faceEncodings = firstFace ? [{
        id: firstFace.id,
        imageUrl: firstFace.imageUrl || '',
        image_path: firstFace.imageUrl || '',
      }] : [];

      return {
        id: u.id,
        username: u.username,
        first_name: u.firstName || u.username,
        last_name: u.lastName || '',
        name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.username,
        phone: u.phone || '',
        position: u.position || '',
        department: { id: u.role, name: u.role },
        monthly_salary: u.monthlySalary || 5000000,
        work_start_time: u.workStartTime || '09:00',
        work_end_time: u.workEndTime || '18:00',
        store_id: u.storeId,
        branch_id: u.branchId,
        birth_date: u.birthDate || '',
        birthDate: u.birthDate || '',
        passport_series: u.passportSeries || '',
        passportSeries: u.passportSeries || '',
        jshshir: u.jshshir || '',
        passport_front: '',
        passportFront: '',
        passport_back: '',
        passportBack: '',
        is_hidden: Boolean(u.isHidden),
        isHidden: Boolean(u.isHidden),
        has_face: faceCount > 0,
        face_count: faceCount,
        faceTemplates: faceEncodings,
        face_encodings: faceEncodings,
      };
    });
  }

  // ===== Single Employee Full Details (with Passport & Face files on demand) =====
  @Get('employees/:id')
  async getEmployeeById(@Param('id') id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: +id },
      include: {
        branch: true,
        store: true,
        faceTemplates: true,
      },
    });
    if (!user) return null;

    const faceEncodings = (user.faceTemplates || []).map(ft => ({
      id: ft.id,
      imageUrl: ft.imageUrl || '',
      image_path: ft.imageUrl || (ft.template ? (ft.template.startsWith('data:') || ft.template.startsWith('http') ? ft.template : `data:image/jpeg;base64,${ft.template}`) : ''),
    }));

    return {
      id: user.id,
      username: user.username,
      first_name: user.firstName || user.username,
      last_name: user.lastName || '',
      name: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username,
      phone: user.phone || '',
      position: user.position || '',
      department: { id: user.role, name: user.role },
      monthly_salary: user.monthlySalary || 5000000,
      work_start_time: user.workStartTime || '09:00',
      work_end_time: user.workEndTime || '18:00',
      store_id: user.storeId,
      branch_id: user.branchId,
      birth_date: user.birthDate || '',
      birthDate: user.birthDate || '',
      passport_series: user.passportSeries || '',
      passportSeries: user.passportSeries || '',
      jshshir: user.jshshir || '',
      passport_front: user.passportFront || '',
      passportFront: user.passportFront || '',
      passport_back: user.passportBack || '',
      passportBack: user.passportBack || '',
      is_hidden: Boolean(user.isHidden),
      isHidden: Boolean(user.isHidden),
      has_face: (user.faceTemplates || []).length > 0,
      face_count: (user.faceTemplates || []).length,
      faceTemplates: faceEncodings,
      face_encodings: faceEncodings,
    };
  }

  @Patch('employees/:id/toggle-hide')
  async toggleHideEmployee(@Param('id') id: string) {
    const user = await this.prisma.user.findUnique({ where: { id: +id } });
    if (!user) {
      return { success: false, message: 'User not found' };
    }
    const updated = await this.prisma.user.update({
      where: { id: +id },
      data: { isHidden: !user.isHidden },
    });
    return { id: updated.id, isHidden: updated.isHidden, is_hidden: updated.isHidden };
  }

  @Post('employees')
  async createEmployee(@Body() body: any) {
    const role = body.role || (body.position === 'Кассир' ? 'CASHIER' : body.position === 'Складчи' ? 'WAREHOUSE' : 'MARKETING');
    return this.prisma.user.create({
      data: {
        username: body.username || `user_${Date.now()}`,
        password: body.password || '123456',
        firstName: body.first_name || body.firstName || '',
        lastName: body.last_name || body.lastName || '',
        phone: body.phone || null,
        position: body.position || null,
        monthlySalary: Number(body.monthly_salary || body.monthlySalary) || 5000000,
        workStartTime: body.work_start_time || body.workStartTime || '09:00',
        workEndTime: body.work_end_time || body.workEndTime || '18:00',
        storeId: (body.store_id || body.storeId) ? Number(body.store_id || body.storeId) : null,
        birthDate: body.birth_date || body.birthDate || null,
        passportSeries: body.passport_series || body.passportSeries || null,
        jshshir: body.jshshir || null,
        passportFront: body.passport_front || body.passportFront || null,
        passportBack: body.passport_back || body.passportBack || null,
        isHidden: Boolean(body.is_hidden ?? body.isHidden ?? false),
        role: role as any,
      },
    });
  }

  @Put('employees/:id')
  async updateEmployee(@Param('id') id: string, @Body() body: any) {
    const updateData: any = {};
    if (body.first_name !== undefined || body.firstName !== undefined) updateData.firstName = body.first_name ?? body.firstName;
    if (body.last_name !== undefined || body.lastName !== undefined) updateData.lastName = body.last_name ?? body.lastName;
    if (body.phone !== undefined) updateData.phone = body.phone;
    if (body.position !== undefined) updateData.position = body.position;
    if (body.monthly_salary !== undefined || body.monthlySalary !== undefined) updateData.monthlySalary = Number(body.monthly_salary ?? body.monthlySalary);
    if (body.work_start_time !== undefined || body.workStartTime !== undefined) updateData.workStartTime = body.work_start_time ?? body.workStartTime;
    if (body.work_end_time !== undefined || body.workEndTime !== undefined) updateData.workEndTime = body.work_end_time ?? body.workEndTime;
    if (body.store_id !== undefined || body.storeId !== undefined) updateData.storeId = (body.store_id || body.storeId) ? Number(body.store_id || body.storeId) : null;
    if (body.birth_date !== undefined || body.birthDate !== undefined) updateData.birthDate = body.birth_date ?? body.birthDate;
    if (body.passport_series !== undefined || body.passportSeries !== undefined) updateData.passportSeries = body.passport_series ?? body.passportSeries;
    if (body.jshshir !== undefined) updateData.jshshir = body.jshshir;
    if (body.passport_front !== undefined || body.passportFront !== undefined) updateData.passportFront = body.passport_front ?? body.passportFront;
    if (body.passport_back !== undefined || body.passportBack !== undefined) updateData.passportBack = body.passport_back ?? body.passportBack;
    if (body.is_hidden !== undefined || body.isHidden !== undefined) updateData.isHidden = Boolean(body.is_hidden ?? body.isHidden);

    return this.prisma.user.update({
      where: { id: +id },
      data: updateData,
    });
  }

  @Delete('employees/:id')
  async deleteEmployee(@Param('id') id: string) {
    const userId = +id;
    await this.prisma.faceTemplate.deleteMany({
      where: { userId },
    });
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        status: 'DELETED',
        passportFront: null,
        passportBack: null,
      },
    });
  }

  @Delete('employees/:empId/faces/:faceId')
  async deleteEmployeeFace(@Param('faceId') faceId: string) {
    return this.attendanceService.deleteFace(+faceId);
  }

  @Delete('employees/:empId/faces')
  async deleteAllEmployeeFaces(@Param('empId') empId: string) {
    return this.prisma.faceTemplate.deleteMany({
      where: { userId: +empId },
    });
  }

  @Post('employees/:id/register-camera-faces')
  async registerCameraFaces(@Param('id') id: string, @Body() body: any) {
    const userId = Number(id);
    const images = body.images_base64 || body.images || [];
    const descriptors = body.face_descriptors || body.descriptors || [];

    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      const desc = descriptors[i] || null;
      await this.attendanceService.registerFace({
        userId,
        template: img,
        vector: desc,
      });
    }
    return {
      status: 'success',
      message: 'FaceID биометрик расмлари базага сақланди!',
    };
  }

  // ===== Standard Attendance Check-In / Check-Out =====
  @Post('attendance/check-in')
  @UseInterceptors(AnyFilesInterceptor())
  checkIn(
    @Req() req: Request,
    @Res() res: Response,
    @UploadedFiles() files: Express.Multer.File[] = [],
    @Body() body: any,
  ) {
    const b: any = body || {};
    return this.attendanceService.checkIn({
      userId: b.userId ? Number(b.userId) : undefined,
      faceTemplateId: b.faceTemplateId ? Number(b.faceTemplateId) : undefined,
      branchId: b.branchId ? Number(b.branchId) : undefined,
      storeId: b.storeId ? Number(b.storeId) : undefined,
      deviceId: b.deviceId,
      similarity: b.similarity,
      payload: b.payload,
    }).then(result => res.json(result));
  }

  @Post('attendance/check-out')
  @UseInterceptors(AnyFilesInterceptor())
  checkOut(
    @Req() req: Request,
    @Res() res: Response,
    @UploadedFiles() files: Express.Multer.File[] = [],
    @Body() body: any,
  ) {
    const b: any = body || {};
    return this.attendanceService.checkOut({
      userId: b.userId ? Number(b.userId) : undefined,
      faceTemplateId: b.faceTemplateId ? Number(b.faceTemplateId) : undefined,
      branchId: b.branchId ? Number(b.branchId) : undefined,
      storeId: b.storeId ? Number(b.storeId) : undefined,
      deviceId: b.deviceId,
      similarity: b.similarity,
      payload: b.payload,
    }).then(result => res.json(result));
  }

  @Post('attendance')
  createManual(@Body() body: any) {
    return this.attendanceService.createManual(body);
  }

  @Post('attendance/manual-mark')
  manualMark(@Body() body: any) {
    return this.attendanceService.createManual(body);
  }

  @Get('attendance/today')
  getToday() {
    return this.attendanceService.getTodayAttendance();
  }

  @Get('attendance/salary-summary')
  getSalarySummary(@Query() query: any) {
    return this.attendanceService.getSalarySummary(query);
  }

  @Get('attendance/employee-salary/:userId')
  getEmployeeSalaryDetail(@Param('userId') userId: string, @Query() query: any) {
    return this.attendanceService.getEmployeeSalaryDetail(+userId, query);
  }

  @Get('attendance/history/:employeeId')
  getHistory(@Param('employeeId') employeeId: string) {
    return this.attendanceService.getEmployeeHistory(+employeeId);
  }

  @Get('attendance')
  findAll(@Query() query: any) {
    return this.attendanceService.findAll(query);
  }

  @Get('attendance/:id')
  findOne(@Param('id') id: string) {
    return this.attendanceService.findOne(+id);
  }

  @Patch('attendance/:id')
  update(@Param('id') id: string, @Body() body: any) {
    return this.attendanceService.update(+id, body);
  }

  @Put('attendance/:id')
  updatePut(@Param('id') id: string, @Body() body: any) {
    return this.attendanceService.update(+id, body);
  }

  @Delete('attendance/:id')
  remove(@Param('id') id: string, @Req() req: any) {
    return this.attendanceService.remove(+id, req?.user?.id);
  }

  // ===== Face Registration & Management =====
  @Post('attendance/register-face')
  registerFace(@Body() body: any) {
    return this.attendanceService.registerFace(body);
  }

  @Get('attendance/faces')
  listFaces(@Query() query: any) {
    return this.attendanceService.listFaces(query);
  }

  @Delete('attendance/faces/:id')
  deleteFace(@Param('id') id: string) {
    return this.attendanceService.deleteFace(+id);
  }
}

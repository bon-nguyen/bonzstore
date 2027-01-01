import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import {
  ADMIN_MANAGER_ROLES,
  PERMISSIONS,
} from '../../common/constants/rbac.constants';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  AddManualVideoDto,
  AnalyticsQueryDto,
  AnalyzeVideoDto,
  BarcodeScanDto,
  BulkMatchOrdersByTimeDto,
  CreateClipDto,
  CreateOccurrenceDto,
  MatchOrderByTimeDto,
  OrderVideoOrdersQueryDto,
  SearchOrderInVideoDto,
  SyncYouTubeDto,
  UpdateOccurrenceDto,
  UploadYouTubeCookiesDto,
  VideosListQueryDto,
} from './dto/order-videos.dto';
import { OrderVideosService } from './order-videos.service';

@ApiTags('order-videos')
@ApiBearerAuth()
@Controller('order-videos')
@Roles(...ADMIN_MANAGER_ROLES)
@RequirePermissions(PERMISSIONS.DASHBOARD_VIEW)
export class OrderVideosController {
  constructor(private readonly orderVideosService: OrderVideosService) {}

  // ==================== YOUTUBE OAUTH 2.0 & SYNC ====================

  @Get('youtube/status')
  @ApiOperation({
    summary: 'Trạng thái kết nối YouTube Live & bộ key DEV/PROD đang áp dụng',
  })
  getYouTubeStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.orderVideosService.getYouTubeStatus(user);
  }

  @Get('youtube/auth-url')
  @ApiOperation({
    summary: 'Lấy URL Google OAuth 2.0 theo bộ key DEV/PROD trong .env',
  })
  getYouTubeAuthUrl(@CurrentUser() user: AuthenticatedUser) {
    return this.orderVideosService.createYouTubeAuthUrl(user);
  }

  @Public()
  @Get('youtube/callback')
  @ApiOperation({ summary: 'Callback Google OAuth 2.0 cho YouTube Data API v3' })
  async youtubeOAuthCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Res() res: Response,
  ) {
    const redirectUrl = await this.orderVideosService.handleOAuthCallback(
      code,
      state,
    );
    return res.redirect(redirectUrl);
  }

  @Post('youtube/disconnect')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Ngắt kết nối kênh YouTube' })
  disconnectYouTube(@CurrentUser() user: AuthenticatedUser) {
    return this.orderVideosService.disconnectYouTube(user);
  }

  @Post('youtube/sync')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Đồng bộ toàn bộ sự kiện phát trực tiếp thật từ YouTube (kể cả video Riêng tư / Thiết bị di động)',
  })
  syncYouTubeVideos(
    @Body() dto: SyncYouTubeDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.syncYouTubeVideos(user, dto?.fullSync ?? true);
  }

  // ==================== VIDEOS & OCR ====================

  @Get('videos')
  @ApiOperation({ summary: 'Danh sách video livestream đã đồng bộ' })
  listVideos(
    @Query() query: VideosListQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.listVideos(query, user);
  }

  @Post('videos')
  @ApiOperation({
    summary: 'Thêm video YouTube Live thật bằng URL hoặc Video ID',
  })
  addManualVideo(
    @Body() dto: AddManualVideoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.addManualVideo(dto, user);
  }

  @Get('system-capabilities')
  @ApiOperation({
    summary:
      'Kiểm tra trạng thái công cụ phân tích & cắt video trên máy chủ (yt-dlp, ffmpeg, Gemini Vision, cookies)',
  })
  getSystemCapabilities(@CurrentUser() user: AuthenticatedUser) {
    return this.orderVideosService.getSystemCapabilities(user);
  }

  @Post('youtube/cookies')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Nạp tệp youtube-cookies.txt (Netscape) trực tiếp từ Dashboard để quét & cắt video Riêng tư không cần sửa .env',
  })
  uploadYouTubeCookies(
    @Body() dto: UploadYouTubeCookiesDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.uploadYouTubeCookies(dto, user);
  }

  @Get('videos/:id/occurrences')
  @ApiOperation({
    summary: 'Lấy toàn bộ mốc mã vận đơn đã đánh dấu theo trình tự trong 1 video livestream',
  })
  listVideoOccurrences(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.listVideoOccurrences(id, user);
  }

  @Post('videos/:id/analyze')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Quét phân tích khung hình video thật bằng yt-dlp + ffmpeg + AI Vision để tự động phát hiện mã vận đơn & note mốc thời gian',
  })
  startVideoAnalysis(
    @Param('id') id: string,
    @Body() dto: AnalyzeVideoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.startVideoAnalysis(id, dto, user);
  }

  @Post('videos/:id/search-order')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Tìm kiếm mã đơn hàng / mã vận đơn cụ thể bên trong video bằng AI Vision (có ảnh chụp khung hình & tự cắt đến đơn kế tiếp)',
  })
  startOrderSearchInVideo(
    @Param('id') id: string,
    @Body() dto: SearchOrderInVideoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.startOrderSearchInVideo(id, dto, user);
  }

  @Post('videos/:id/analyze-cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Hủy tác vụ quét/tìm đơn hàng đang chạy của video',
  })
  cancelVideoAnalysis(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.cancelVideoAnalysis(id, user);
  }

  @Get('videos/:id/analyze-status')
  @ApiOperation({
    summary: 'Lấy tiến trình quét phân tích khung hình đang chạy của 1 video',
  })
  getVideoAnalysisStatus(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.getVideoAnalysisStatus(id, user);
  }

  @Post('videos/:id/scan-ocr')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Quét trích xuất mã đơn thật từ mô tả/mốc thời gian video YouTube',
  })
  runOcrScan(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.runOcrScanOnVideo(id, user);
  }

  // ==================== ORDERS AUDIT & OCCURRENCES ====================

  @Get('orders')
  @ApiOperation({
    summary:
      'Tra cứu đơn hàng theo mã (tự phân loại 1 lần = Video Gói, >=2 lần A/B = Gói & Trả)',
  })
  listOrders(
    @Query() query: OrderVideoOrdersQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.listOrders(query, user);
  }

  @Post('occurrences/barcode-scan')
  @ApiOperation({
    summary: 'Chấm mốc nhanh từ máy quét mã vạch (tự tạo khung cắt & phân loại)',
  })
  recordBarcodeScan(
    @Body() dto: BarcodeScanDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.recordBarcodeScan(dto, user);
  }

  @Post('occurrences/match-by-time')
  @ApiOperation({
    summary:
      'Tự động tìm đúng video YouTube Live theo thời điểm đóng gói và gắn mốc mã vận đơn',
  })
  matchOrderByTime(
    @Body() dto: MatchOrderByTimeDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.matchOrderByTime(dto, user);
  }

  @Post('occurrences/import-batch')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Import hàng loạt danh sách mã vận đơn + thời điểm đóng gói (CSV/Excel TikTok & Shopee) để tự khớp vào toàn bộ livestream',
  })
  bulkMatchOrdersByTime(
    @Body() dto: BulkMatchOrdersByTimeDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.bulkMatchOrdersByTime(dto, user);
  }

  @Post('occurrences')
  @ApiOperation({ summary: 'Đánh dấu thủ công mốc thời gian mã đơn trong video' })
  createOccurrence(
    @Body() dto: CreateOccurrenceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.createOccurrence(dto, user);
  }

  @Patch('occurrences/:id')
  @ApiOperation({
    summary: 'Chỉnh sửa mốc thời gian / nhãn Video Gói hoặc Trả',
  })
  updateOccurrence(
    @Param('id') id: string,
    @Body() dto: UpdateOccurrenceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.updateOccurrence(id, dto, user);
  }

  @Delete('occurrences/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Xóa mốc thời gian xuất hiện đơn hàng' })
  deleteOccurrence(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.deleteOccurrence(id, user);
  }

  // ==================== CLIPPING, STITCHING & EXPORT ====================

  @Get('clips')
  @ApiOperation({ summary: 'Danh sách clip cắt/ghép bằng chứng đã lưu' })
  listClips(@CurrentUser() user: AuthenticatedUser) {
    return this.orderVideosService.listClips(user);
  }

  @Post('clips')
  @ApiOperation({
    summary: 'Lưu clip đơn hoặc clip ghép nhiều đoạn (Gói + Trả)',
  })
  createClip(
    @Body() dto: CreateClipDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.createClip(dto, user);
  }

  @Post('clips/quick-export')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cắt & xuất nhanh 1-click file MP4 cho đoạn video gói hàng (VD: 1:00 -> 2:00)',
  })
  quickCutAndExportClip(
    @Body() dto: CreateClipDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.quickCutAndExportClip(dto, user);
  }

  @Post('clips/:id/export-mp4')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Xuất file MP4 qua yt-dlp + ffmpeg' })
  exportClipToMp4(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.exportClipToMp4(id, user);
  }

  @Get('clips/:id/download')
  @ApiOperation({ summary: 'Tải file MP4 bằng chứng đã xuất' })
  async downloadClip(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const { fullPath, fileName } =
      await this.orderVideosService.getClipDownloadPath(id, user);
    return res.download(fullPath, fileName);
  }

  @Delete('clips/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Xóa clip bằng chứng' })
  deleteClip(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.deleteClip(id, user);
  }

  // ==================== FREQUENCY ANALYTICS ====================

  @Get('analytics')
  @ApiOperation({ summary: 'Thống kê tần suất video, tỷ lệ Gói vs Trả & sàn' })
  getAnalytics(
    @Query() query: AnalyticsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.orderVideosService.getAnalytics(query, user);
  }
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export const ORDER_VIDEO_PLATFORMS = ['TIKTOK_SHOP', 'SHOPEE', 'LOCAL'] as const;
export type OrderVideoPlatform = (typeof ORDER_VIDEO_PLATFORMS)[number];

export const ORDER_VIDEO_CLASSIFICATIONS = ['PACKING', 'RETURN'] as const;
export type OrderVideoClassification =
  (typeof ORDER_VIDEO_CLASSIFICATIONS)[number];

export const ORDER_VIDEO_SOURCES = [
  'BARCODE_SCANNER',
  'OCR_AUTO',
  'MANUAL',
] as const;
export type OrderVideoSource = (typeof ORDER_VIDEO_SOURCES)[number];

export const VIDEO_VISIBILITIES = ['PUBLIC', 'UNLISTED', 'PRIVATE'] as const;
export type VideoVisibility = (typeof VIDEO_VISIBILITIES)[number];

export class OrderVideoOrdersQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 10;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: ['ALL', ...ORDER_VIDEO_PLATFORMS] })
  @IsOptional()
  @IsIn(['ALL', ...ORDER_VIDEO_PLATFORMS])
  platform?: 'ALL' | OrderVideoPlatform = 'ALL';

  @ApiPropertyOptional({ enum: ['ALL', 'PACKING_ONLY', 'PACKING_AND_RETURN'] })
  @IsOptional()
  @IsIn(['ALL', 'PACKING_ONLY', 'PACKING_AND_RETURN'])
  classification?: 'ALL' | 'PACKING_ONLY' | 'PACKING_AND_RETURN' = 'ALL';

  @ApiPropertyOptional({ default: 'latestEventAt' })
  @IsOptional()
  @IsString()
  sortBy?: string = 'latestEventAt';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc' = 'desc';
}

export class VideosListQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 10;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}

export class AddManualVideoDto {
  @ApiProperty({ description: 'URL hoặc YouTube Video ID' })
  @IsString()
  @IsNotEmpty({ message: 'Link hoặc mã video YouTube không được để trống' })
  @MaxLength(255)
  youtubeUrlOrId: string;

  @ApiProperty({ description: 'Tiêu đề livestream / video đóng gói' })
  @IsString()
  @IsNotEmpty({ message: 'Tiêu đề video không được để trống' })
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional({ default: 3600 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(86400)
  durationSeconds?: number = 3600;

  @ApiPropertyOptional({ enum: VIDEO_VISIBILITIES, default: 'UNLISTED' })
  @IsOptional()
  @IsIn(VIDEO_VISIBILITIES)
  visibility?: VideoVisibility = 'UNLISTED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  publishedAt?: string;
}

export class BarcodeScanDto {
  @ApiProperty({ description: 'Mã đơn hàng / Mã vận đơn quét từ máy barcode' })
  @IsString()
  @IsNotEmpty({ message: 'Mã đơn hàng không được để trống' })
  @MaxLength(64)
  orderCode: string;

  @ApiProperty({ enum: ORDER_VIDEO_PLATFORMS, default: 'TIKTOK_SHOP' })
  @IsIn(ORDER_VIDEO_PLATFORMS)
  platform: OrderVideoPlatform;

  @ApiProperty({ description: 'ID video livestream trong hệ thống' })
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng chọn video livestream tương ứng' })
  @MaxLength(80)
  videoId: string;

  @ApiProperty({ description: 'Mốc giây xuất hiện đơn trong video' })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(86400)
  timestampSec: number;

  @ApiPropertyOptional({ description: 'Giây bắt đầu clip (mặc định timestamp - 10s)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(86400)
  startSec?: number;

  @ApiPropertyOptional({ description: 'Giây kết thúc clip (mặc định timestamp + 45s)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(86400)
  endSec?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class CreateOccurrenceDto extends BarcodeScanDto {
  @ApiPropertyOptional({ enum: ORDER_VIDEO_SOURCES, default: 'MANUAL' })
  @IsOptional()
  @IsIn(ORDER_VIDEO_SOURCES)
  source?: OrderVideoSource = 'MANUAL';

  @ApiPropertyOptional({ enum: ORDER_VIDEO_CLASSIFICATIONS })
  @IsOptional()
  @IsIn(ORDER_VIDEO_CLASSIFICATIONS)
  classificationOverride?: OrderVideoClassification;
}

export class UpdateOccurrenceDto {
  @ApiPropertyOptional({ enum: ORDER_VIDEO_PLATFORMS })
  @IsOptional()
  @IsIn(ORDER_VIDEO_PLATFORMS)
  platform?: OrderVideoPlatform;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(86400)
  timestampSec?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(86400)
  startSec?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(86400)
  endSec?: number;

  @ApiPropertyOptional({ enum: ORDER_VIDEO_CLASSIFICATIONS })
  @IsOptional()
  @IsIn(ORDER_VIDEO_CLASSIFICATIONS)
  classification?: OrderVideoClassification;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  manualOverride?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class ClipSegmentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  videoId: string;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(86400)
  startSec: number;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(86400)
  endSec: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  label?: string;

  @ApiPropertyOptional({ enum: ORDER_VIDEO_CLASSIFICATIONS })
  @IsOptional()
  @IsIn(ORDER_VIDEO_CLASSIFICATIONS)
  classification?: OrderVideoClassification;
}

export class CreateClipDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Tiêu đề clip không được để trống' })
  @MaxLength(160)
  title: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Mã đơn hàng không được để trống' })
  @MaxLength(64)
  orderCode: string;

  @ApiProperty({ type: [ClipSegmentDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Cần ít nhất 1 đoạn video để cắt hoặc ghép' })
  @ValidateNested({ each: true })
  @Type(() => ClipSegmentDto)
  segments: ClipSegmentDto[];
}

export class SyncYouTubeDto {
  @ApiPropertyOptional({
    description:
      'true = đồng bộ toàn bộ lịch sử sự kiện phát trực tiếp (phân trang hết ~1000+ video), false = 100 video mới nhất',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  fullSync?: boolean = true;
}

export class MatchOrderByTimeDto {
  @ApiProperty({ description: 'Mã đơn hàng / Mã vận đơn TikTok hoặc Shopee' })
  @IsString()
  @IsNotEmpty({ message: 'Mã đơn hàng không được để trống' })
  @MaxLength(64)
  orderCode: string;

  @ApiProperty({
    description:
      'Thời điểm đóng gói / hoàn hàng (ISO 8601, VD: 2026-12-21T09:15:30+07:00)',
  })
  @IsString()
  @IsNotEmpty({ message: 'Thời điểm đóng gói không được để trống' })
  @MaxLength(64)
  packedAt: string;

  @ApiPropertyOptional({ enum: ORDER_VIDEO_PLATFORMS, default: 'TIKTOK_SHOP' })
  @IsOptional()
  @IsIn(ORDER_VIDEO_PLATFORMS)
  platform?: OrderVideoPlatform = 'TIKTOK_SHOP';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class BulkMatchOrdersByTimeDto {
  @ApiProperty({ type: [MatchOrderByTimeDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Danh sách đơn cần khớp không được để trống' })
  @ValidateNested({ each: true })
  @Type(() => MatchOrderByTimeDto)
  items: MatchOrderByTimeDto[];
}

export class AnalyzeVideoDto {
  @ApiPropertyOptional({
    description: 'Giây bắt đầu quét phân tích trong video (mặc định 0)',
    default: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(86400)
  startSec?: number = 0;

  @ApiPropertyOptional({
    description:
      'Giây kết thúc quét phân tích (mặc định 300s = 5 phút đầu; truyền 0 hoặc bỏ trống khi fullVideo=true để quét hết)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(86400)
  endSec?: number;

  @ApiPropertyOptional({
    description: 'true = quét toàn bộ thời lượng video',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  fullVideo?: boolean = false;

  @ApiPropertyOptional({
    description: 'Khoảng cách lấy mẫu khung hình (giây), mặc định 5 giây/frame',
    default: 5,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(60)
  intervalSec?: number = 5;

  @ApiPropertyOptional({
    enum: ['ALL', ...ORDER_VIDEO_PLATFORMS],
    default: 'ALL',
    description: 'Lọc theo sàn thương mại để AI ưu tiên nhận diện nhanh hơn',
  })
  @IsOptional()
  @IsIn(['ALL', ...ORDER_VIDEO_PLATFORMS])
  platformFilter?: 'ALL' | OrderVideoPlatform = 'ALL';
}

export class SearchOrderInVideoDto {
  @ApiProperty({
    description:
      'Mã đơn hàng / mã vận đơn (đầy đủ hoặc 4-6 số cuối) hoặc từ khóa sản phẩm/khách hàng cần tìm trong video',
    example: 'SPXVN059218492',
  })
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập mã đơn hàng / mã vận đơn cần tìm' })
  @MaxLength(100)
  query: string;

  @ApiPropertyOptional({
    description: 'Giây bắt đầu tìm kiếm trong video (mặc định 0)',
    default: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(86400)
  startSec?: number = 0;

  @ApiPropertyOptional({
    description: 'Giây kết thúc tìm kiếm (bỏ trống khi fullVideo=true)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(86400)
  endSec?: number;

  @ApiPropertyOptional({
    description: 'true = tìm trên toàn bộ thời lượng video',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  fullVideo?: boolean = true;

  @ApiPropertyOptional({
    description: 'Khoảng cách lấy mẫu khung hình (giây), mặc định 5 giây/frame',
    default: 5,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(60)
  intervalSec?: number = 5;

  @ApiPropertyOptional({
    description:
      'true = tự động dừng ngay sau khi tìm thấy đơn (và quét thêm 1 nhịp để lấy mốc kết thúc cắt clip)',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  stopOnFirstMatch?: boolean = true;

  @ApiPropertyOptional({
    enum: ['ALL', ...ORDER_VIDEO_PLATFORMS],
    default: 'ALL',
    description: 'Lọc theo sàn thương mại để AI tìm đơn nhanh và chuẩn hơn',
  })
  @IsOptional()
  @IsIn(['ALL', ...ORDER_VIDEO_PLATFORMS])
  platformFilter?: 'ALL' | OrderVideoPlatform = 'ALL';
}

export class UploadYouTubeCookiesDto {
  @ApiProperty({
    description:
      'Nội dung tệp youtube-cookies.txt (định dạng Netscape xuất từ tiện ích Get cookies.txt LOCALLY)',
  })
  @IsString()
  @IsNotEmpty({ message: 'Nội dung tệp cookies.txt không được để trống' })
  @MaxLength(500000, { message: 'Tệp cookies.txt vượt quá dung lượng cho phép (500KB)' })
  content: string;
}

export class AnalyticsQueryDto {
  @ApiPropertyOptional({ default: 14 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(90)
  days?: number = 14;
}


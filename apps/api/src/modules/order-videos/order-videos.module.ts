import { Module } from '@nestjs/common';
import { OrderVideosController } from './order-videos.controller';
import { OrderVideosService } from './order-videos.service';
import { VideoAnalyzerService } from './video-analyzer.service';

@Module({
  controllers: [OrderVideosController],
  providers: [OrderVideosService, VideoAnalyzerService],
  exports: [OrderVideosService, VideoAnalyzerService],
})
export class OrderVideosModule {}

import { Module } from '@nestjs/common';
import { OrderVideosController } from './order-videos.controller';
import { OrderVideosService } from './order-videos.service';

@Module({
  controllers: [OrderVideosController],
  providers: [OrderVideosService],
  exports: [OrderVideosService],
})
export class OrderVideosModule {}


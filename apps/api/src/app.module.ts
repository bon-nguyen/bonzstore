import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import * as Joi from 'joi';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { PrismaModule } from './database/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { CashbookModule } from './modules/cashbook/cashbook.module';
import { CategoriesModule } from './modules/categories/categories.module';
import { HealthModule } from './modules/health/health.module';
import { ImportsModule } from './modules/imports/imports.module';
import { LogisticsModule } from './modules/logistics/logistics.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OrderVideosModule } from './modules/order-videos/order-videos.module';
import { ProductsModule } from './modules/products/products.module';
import { RolesModule } from './modules/roles/roles.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [`.env.${process.env.NODE_ENV || 'development'}`, '.env'],
      validationSchema: Joi.object({
        NODE_ENV: Joi.string()
          .valid('development', 'production', 'test')
          .default('development'),
        PORT: Joi.number().default(4000),
        SESSION_IDLE_DAYS: Joi.number().integer().min(1).max(30).default(7),
        DASHBOARD_URL: Joi.string().default('http://localhost:5173'),
        DATABASE_URL: Joi.string().required(),
        JWT_SECRET: Joi.string().default(
          'bonzstore-super-secret-jwt-access-key-2026',
        ),
        JWT_EXPIRES_IN: Joi.string().default('1d'),
        CORS_ORIGIN: Joi.string().default(
          'http://localhost:3000,http://localhost:5173',
        ),
        // YouTube Data API v3 & OAuth 2.0 (tách bằng file .env theo môi trường Dev / Production)
        YOUTUBE_CLIENT_ID: Joi.string().allow('').optional(),
        YOUTUBE_CLIENT_SECRET: Joi.string().allow('').optional(),
        YOUTUBE_API_KEY: Joi.string().allow('').optional(),
        YOUTUBE_REDIRECT_URI: Joi.string().allow('').optional(),
        YOUTUBE_COOKIES_BROWSER: Joi.string().allow('').optional(),
        YOUTUBE_COOKIES_FILE: Joi.string().allow('').optional(),
        // AI Vision (Gemini) phân tích khung hình video phát hiện mã vận đơn
        GEMINI_API_KEY: Joi.string().allow('').optional(),
        GEMINI_VISION_MODEL: Joi.string()
          .allow('')
          .default('gemini-3.5-flash-lite'),
      }),
    }),
    PrismaModule,
    NotificationsModule,
    AuthModule,
    RolesModule,
    UsersModule,
    CategoriesModule,
    ProductsModule,
    CashbookModule,
    ImportsModule,
    LogisticsModule,
    OrderVideosModule,
    HealthModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionsGuard,
    },
  ],
})
export class AppModule {}

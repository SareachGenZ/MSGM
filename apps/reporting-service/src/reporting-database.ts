import {
  Inject,
  Injectable,
  ServiceUnavailableException,
  type OnModuleDestroy,
} from "@nestjs/common";
import { PrismaClient } from "../generated/prisma/index.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";

@Injectable()
export class ReportingDatabase implements OnModuleDestroy {
  private client?: PrismaClient;
  constructor(@Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv) {}
  get() {
    if (!this.env.DATABASE_URL) throw new ServiceUnavailableException();
    return (this.client ??= new PrismaClient({ datasourceUrl: this.env.DATABASE_URL }));
  }
  async onModuleDestroy() {
    await this.client?.$disconnect();
  }
}

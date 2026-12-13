import { AuthModule } from "../auth/auth.module";
import { Module } from "@nestjs/common";
import { ChatAdminController, ChatController } from "./chat.controller";
import { ChatService } from "./chat.service";

@Module({
  imports: [AuthModule],
  controllers: [ChatController, ChatAdminController],
  providers: [ChatService],
  exports: [ChatService],
})
export class ChatModule {}

import "dotenv/config";
import express from 'express'
import cors from 'cors'
import session from "express-session";
import passport from "passport";
import agentRouter from "./routes/agent";
import { agentRunRouter } from "./agent/agent";
import ingestRouter from "./routes/ingest";
import {userRouter} from "./routes/user";
import scanRouter from './routes/scan'
import chatsRouter from './routes/chats'

const app = express()
app.use(express.json())
app.use(
    cors({
      origin: "http://localhost:5173",
      credentials: true,
    })
  );
passport.serializeUser((user, done) => {
    done(null, user);
  });

passport.deserializeUser((user, done) => {
    done(null, user as Express.User);
  });

app.use(
    session({
      secret: process.env.SESSION_SECRET!,
      resave: false,
      saveUninitialized: false,
    })
  );

app.use(passport.initialize());
app.use(passport.session());
app.use('/chats', chatsRouter)
app.use('/scan', scanRouter)
app.use('/agents',agentRunRouter)
app.use('/agent',agentRouter)
app.use('/ingestion',ingestRouter)
app.use('/', userRouter);

app.listen(3001)
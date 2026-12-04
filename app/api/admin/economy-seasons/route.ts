import { NextRequest, NextResponse } from "next/server"
import pool from "@/lib/db"
import { adminAccessDenied, requireAdminRequest } from "@/lib/admin-access"
import { auditAdmin } from "@/lib/platform-settings"
import { assertEconomySeasonSchema, EconomySeasonSchemaError } from "@/lib/economy-seasons"
import { applyNPCredits } from "@/lib/np-ledger"
import { randomUUID } from "node:crypto"
import { economyConfigDiff, getActiveEconomyConfig, validateEconomyConfig } from "@/lib/economy-runtime-config"

import { awardRankingRewards, previewRankingRewards, rankingPrizeRules } from "@/lib/admin-ranking-rewards"
import { rankingRewardPeriods, type RankingRewardPeriod } from "@/lib/ranking-reward-periods"

const validRewards=(values:number[])=>values.length>0&&values.length<=100&&values.every(value=>Number.isInteger(value)&&value>=0&&value<=100000)
const failure=(error:string,code:string,status=400,fieldErrors?:Record<string,string>)=>NextResponse.json({error,code,retryable:status>=500,fieldErrors},{status})

type GiftInput={indexNumber:string;amount:number;reason:string}
function giftRows(body:Record<string,unknown>):GiftInput[]{
  const source=Array.isArray(body.gifts)?body.gifts:[{indexNumber:body.indexNumber,amount:body.amount,reason:body.reason??body.note}]
  return source.map(item=>{const row=item as Record<string,unknown>;return {indexNumber:String(row.indexNumber??"").trim(),amount:Number(row.amount??0),reason:String(row.reason??"").trim()}})
}

async function validateGiftRows(client:import("pg").PoolClient,rows:GiftInput[]){
  const normalized=rows.map(row=>row.indexNumber.toLowerCase()),duplicates=new Set(normalized.filter((value,index)=>normalized.indexOf(value)!==index))
  const errors:Array<{row:number;error:string}>=[]
  rows.forEach((row,index)=>{if(!row.indexNumber)errors.push({row:index+1,error:"Index number is required."});if(!Number.isInteger(row.amount)||row.amount<1||row.amount>100000)errors.push({row:index+1,error:"NP amount must be from 1 to 100,000."});if(duplicates.has(row.indexNumber.toLowerCase()))errors.push({row:index+1,error:"Duplicate index number in this gift batch."})})
  const users=normalized.length?await client.query(`SELECT r.uid,r.name,r.index_number,COALESCE(w.balance,0)::int balance FROM mednexus_registered_users r LEFT JOIN mednexus_economy_seasons s ON s.status='active' LEFT JOIN mednexus_season_wallets w ON w.season_id=s.id AND w.user_id=r.uid WHERE LOWER(r.index_number)=ANY($1::text[]) AND r.status='approved'`,[normalized]):{rows:[]}
  const byIndex=new Map(users.rows.map(user=>[String(user.index_number).toLowerCase(),user]))
  rows.forEach((row,index)=>{if(row.indexNumber&&!byIndex.has(row.indexNumber.toLowerCase()))errors.push({row:index+1,error:"No approved learner matches this index number."})})
  return {valid:errors.length===0,errors,rows:rows.map((row,index)=>({...row,row:index+1,learner:byIndex.get(row.indexNumber.toLowerCase())??null})),totalNP:rows.reduce((sum,row)=>sum+(Number.isInteger(row.amount)?row.amount:0),0)}
}

function databaseCode(error:unknown){return typeof error==="object"&&error!==null&&"code" in error?String((error as {code?:unknown}).code??""):""}
function loadFailure(error:unknown){
  if(error instanceof EconomySeasonSchemaError)return {error:"Economy needs the latest database migration before it can be managed.",code:"ECONOMY_SCHEMA_NOT_READY",retryable:false,missing:error.missing}
  if(databaseCode(error).startsWith("08"))return {error:"The database could not be reached. Check the configured database URL and try again.",code:"DATABASE_UNREACHABLE",retryable:true}
  return {error:"Economy could not be loaded. The database responded, but the economy data could not be verified.",code:"ECONOMY_SEASONS_INVALID",retryable:false}
}

async function payload(){
  const [wallet,dryRun,config,revisions,rewardRuns,gifts,learners]=await Promise.all([
    pool.query(`SELECT s.id,s.minimum_eligible_questions,s.monthly_rewards,s.ranking_reward_rules,
      COALESCE(SUM(w.balance),0)::bigint currency_supply,
      COALESCE(SUM(w.lifetime_earned),0)::bigint currency_earned
      FROM mednexus_economy_seasons s
      LEFT JOIN mednexus_season_wallets w ON w.season_id=s.id
      WHERE s.status='active' GROUP BY s.id`),
    pool.query(`SELECT COUNT(*) FILTER(WHERE status='approved')::int approved_users,
      COUNT(*) FILTER(WHERE status<>'approved')::int ineligible_users FROM mednexus_registered_users`),
    getActiveEconomyConfig(pool),
    pool.query(`SELECT id,version,reason,is_active,created_by,created_at,activated_at FROM mednexus_economy_config_revisions ORDER BY created_at DESC LIMIT 20`),
    pool.query(`SELECT r.*,COALESCE(jsonb_agg(jsonb_build_object('userId',p.user_id,'name',u.name,'indexNumber',u.index_number,'place',p.place,'score',p.score,'npAmount',p.np_amount) ORDER BY p.place) FILTER(WHERE p.user_id IS NOT NULL),'[]') recipients FROM mednexus_economy_reward_runs r LEFT JOIN mednexus_economy_reward_recipients p ON p.run_id=r.id LEFT JOIN mednexus_registered_users u ON u.uid=p.user_id WHERE r.reward_type <> 'seasonal' GROUP BY r.id ORDER BY r.executed_at DESC LIMIT 24`),
    pool.query(`SELECT g.id,g.index_number,g.amount,g.reason,g.kind,g.batch_id,g.created_by,g.created_at,u.name FROM mednexus_economy_gifts g LEFT JOIN mednexus_registered_users u ON u.uid=g.user_id ORDER BY g.created_at DESC LIMIT 50`),
    pool.query(`SELECT u.uid,u.name,u.index_number,COALESCE(w.balance,0)::int balance
      FROM mednexus_registered_users u
      LEFT JOIN mednexus_economy_seasons s ON s.status='active'
      LEFT JOIN mednexus_season_wallets w ON w.season_id=s.id AND w.user_id=u.uid
      WHERE u.status='approved'
      ORDER BY u.name,u.index_number`),
  ])
  return {wallet:wallet.rows[0]??null,prizeRules:rankingPrizeRules(wallet.rows[0]??null),dryRunReport:dryRun.rows[0],config,revisions:revisions.rows,rewardRuns:rewardRuns.rows,gifts:gifts.rows,learners:learners.rows}
}

export async function GET(req:NextRequest){
  const admin=await requireAdminRequest(req,"manage_system");if(!admin)return adminAccessDenied(req)
  try{await assertEconomySeasonSchema(pool);const data=await payload();if(req.nextUrl.searchParams.get("download")==="1")return new NextResponse(JSON.stringify(data,null,2),{headers:{"content-type":"application/json","content-disposition":"attachment; filename=mednexus-economy-report.json"}});return NextResponse.json(data)}
  catch(error){console.error("[economy seasons GET]",error);return NextResponse.json(loadFailure(error),{status:503})}
}

export async function POST(req:NextRequest){
  const admin=await requireAdminRequest(req,"manage_system");if(!admin)return adminAccessDenied(req)
  if(admin.role!=="SUPER_ADMIN")return failure("Only a super administrator can change the economy.","SUPER_ADMIN_REQUIRED",403)
  try{
    await assertEconomySeasonSchema(pool);const body=await req.json() as Record<string,unknown>;const action=String(body.action??"")
    if(action==="preview_config"||action==="activate_config"){
      const npConfig=body.npConfig,xpConfig=body.xpConfig,reason=String(body.reason??"").trim(),current=await getActiveEconomyConfig(pool)
      const errors=validateEconomyConfig(npConfig,xpConfig),changes=economyConfigDiff(current,npConfig,xpConfig)
      if(errors.length)return failure("Correct the invalid economy rules.","INVALID_ECONOMY_CONFIG",400,Object.fromEntries(errors.map((value,index)=>[String(index),value])))
      if(!changes.length)return failure("No economy rule changes were found.","NO_CONFIG_CHANGES")
      if(action==="preview_config")return NextResponse.json({ok:true,changes,currentVersion:current.version,retryable:false})
      if(body.confirmation!=="ACTIVATE RULES")return failure("Type ACTIVATE RULES to confirm.","CONFIG_CONFIRMATION_REQUIRED")
      const version=`economy-${new Date().toISOString().replace(/[-:.TZ]/g,"").slice(0,14)}-${randomUUID().slice(0,8)}`
      const client=await pool.connect();try{await client.query("BEGIN");await client.query("SELECT pg_advisory_xact_lock(hashtext('mednexus:economy-config'))");await client.query("UPDATE mednexus_economy_config_revisions SET is_active=FALSE WHERE is_active=TRUE");await client.query(`INSERT INTO mednexus_economy_config_revisions(id,version,np_config,xp_config,reason,is_active,created_by,activated_at) VALUES($1,$2,$3::jsonb,$4::jsonb,$5,TRUE,$6,NOW())`,[randomUUID(),version,JSON.stringify(npConfig),JSON.stringify(xpConfig),reason,admin.uid]);await auditAdmin(client,admin.uid,"activate","economy_config",version,{reason,changes});await client.query("COMMIT")}catch(error){await client.query("ROLLBACK");throw error}finally{client.release()}
      return NextResponse.json({ok:true,...await payload()})
    }
    if(action==="validate_gifts"||action==="lookup_gift"){
      const client=await pool.connect();try{const validation=await validateGiftRows(client,giftRows(body));return NextResponse.json({ok:validation.valid,...validation})}finally{client.release()}
    }
    if (["preview_rewards", "award_rewards", "update_reward_rules"].includes(action)) {
      const period = body.period as RankingRewardPeriod
      if (!rankingRewardPeriods.includes(period)) return failure("Choose a reward period.", "INVALID_REWARD_PERIOD")
      const periodKey = String(body.periodKey ?? "")
      const client = await pool.connect()
      try {
        await client.query("BEGIN")
        if (action === "award_rewards") {
          await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`mednexus:ranking-rewards:${period}:${periodKey}`])
        }
        const { rows: [wallet] } = await client.query(`SELECT id,minimum_eligible_questions,monthly_rewards,ranking_reward_rules
          FROM mednexus_economy_seasons WHERE status='active' FOR ${action === "update_reward_rules" ? "UPDATE" : "SHARE"}`)
        if (!wallet) {
          await client.query("ROLLBACK")
          return failure("No active NP wallet is available.", "NO_ACTIVE_WALLET")
        }
        if (action === "update_reward_rules") {
          const minimumQuestions = body.minimumQuestions
          const prizes = body.prizes
          if (typeof minimumQuestions !== "number" || !Number.isInteger(minimumQuestions) || minimumQuestions < 0 || minimumQuestions > 100000
            || !Array.isArray(prizes) || !validRewards(prizes)) {
            await client.query("ROLLBACK")
            return failure("Enter valid eligibility and NP prizes.", "INVALID_REWARD_RULES")
          }
          if (period === "monthly") {
            await client.query("UPDATE mednexus_economy_seasons SET minimum_eligible_questions=$2,monthly_rewards=$3::jsonb WHERE id=$1",
              [wallet.id, minimumQuestions, JSON.stringify(prizes)])
          } else {
            await client.query("UPDATE mednexus_economy_seasons SET ranking_reward_rules=ranking_reward_rules || $2::jsonb WHERE id=$1",
              [wallet.id, JSON.stringify({ [period]: { minimumQuestions, prizes } })])
          }
          await auditAdmin(client, admin.uid, "update", "ranking_rewards", period, { minimumQuestions, prizes })
        } else {
          const preview = await previewRankingRewards(client, period, periodKey, rankingPrizeRules(wallet)[period], wallet.id)
          if (action === "preview_rewards") {
            await client.query("COMMIT")
            return NextResponse.json({ ok: true, ...preview })
          }
          if (preview.alreadyFinalized || !preview.totalNP || body.confirmation !== `FINALIZE ${periodKey}` || body.fingerprint !== preview.fingerprint) {
            await client.query("ROLLBACK")
            return failure(preview.alreadyFinalized ? "These rewards were already finalized." : "Preview a payable reward run and confirm the current results.", "PAYOUT_CONFIRMATION_REQUIRED", 409)
          }
          await awardRankingRewards(client, wallet.id, period, periodKey, preview, admin.uid)
          await auditAdmin(client, admin.uid, "award", "ranking_rewards", periodKey, { period, totalNP: preview.totalNP })
        }
        await client.query("COMMIT")
      } catch (error) { await client.query("ROLLBACK"); throw error } finally { client.release() }
      return NextResponse.json({ ok: true, ...await payload() })
    }
    if(action==="gift_np"||action==="gift_nt"){
      const rows = giftRows(body)
      if (!rows.length) return failure("Select at least one learner.", "INVALID_GIFT_BATCH")
      const client=await pool.connect(),batchId=rows.length>1?randomUUID():null
      try{await client.query("BEGIN");const validation=await validateGiftRows(client,rows);if(!validation.valid){await client.query("ROLLBACK");return failure("Correct every invalid gift row before sending NP.","INVALID_GIFT_BATCH",400,Object.fromEntries(validation.errors.map(item=>[`row_${item.row}`,item.error])))}
        for(const item of validation.rows){const user=item.learner as {uid:string;name:string;index_number:string};const giftId=randomUUID();await applyNPCredits(client,user.uid,[{source:"admin_gift",sourceId:giftId,amount:item.amount,countsTowardClinicalRank:false,ceilingPolicy:"exempt",metadata:{reason:item.reason,administrator:admin.uid,indexNumber:user.index_number,displayCurrency:"NP",batchId}}]);const season=(await client.query("SELECT id FROM mednexus_economy_seasons WHERE status='active'")).rows[0];await client.query(`INSERT INTO mednexus_economy_gifts(id,season_id,user_id,index_number,amount,reason,kind,batch_id,created_by) VALUES($1,$2,$3,$4,$5,$6,'gift',$7,$8)`,[giftId,season.id,user.uid,user.index_number,item.amount,item.reason,batchId,admin.uid]);await client.query(`INSERT INTO mednexus_user_notifications(id,user_id,type,message,action_url,action_label) VALUES($1,$2,'economy',$3,'/','View balance') ON CONFLICT DO NOTHING`,[`admin-gift-${giftId}`,user.uid,`You received a gift of ${item.amount} NP from MedNexus${item.reason ? `: ${item.reason}` : "."}`]);await auditAdmin(client,admin.uid,"gift","learner_np",user.uid,{giftId,batchId,indexNumber:user.index_number,amount:item.amount,reason:item.reason})}
        await client.query("COMMIT")
      }catch(error){await client.query("ROLLBACK");throw error}finally{client.release()}return NextResponse.json({ok:true,...await payload()})
    }
    return failure("Unknown economy action.", "UNKNOWN_ECONOMY_ACTION")
  }catch(error){
    console.error("[economy seasons POST]",error)
    if(error instanceof EconomySeasonSchemaError||databaseCode(error).startsWith("08"))return NextResponse.json(loadFailure(error),{status:503})
    return failure(error instanceof Error?error.message:"Unable to update the economy.",databaseCode(error)==="23505"?"DUPLICATE_ECONOMY_OPERATION":"ECONOMY_OPERATION_FAILED")
  }
}

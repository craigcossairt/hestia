import {selectedSlots,chooseMeals} from "@/lib/plans/selection";
import { planningConflict } from "@/lib/recipes/diners";
import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { PlanWeekSchema } from "@/lib/ai/prompts/plan-week";
import { addDays, dateInTimeZone, isCalendarDate, normalizeTimeZone } from "@/lib/dates";
import { enrichSavedPlanPhotos, preparePlanRecipes, type SavedPlan } from "@/lib/plans/save-plan";

export const maxDuration = 300;
const Body = z.object({
 week_start:z.string().refine(isCalendarDate).optional(),
 dinners_only:z.boolean().optional(),include_snack:z.boolean().optional(),include_dessert:z.boolean().optional(),include_beverage:z.boolean().optional(),
 regenerate:z.boolean().optional(),request_id:z.string().uuid().optional(),result:PlanWeekSchema,
});
export async function POST(req:NextRequest) {
 try {
  const parsed=Body.safeParse(await req.json().catch(()=>null));
  if(!parsed.success) return NextResponse.json({error:"Check the generated plan dates and meals."},{status:400});
  const body=parsed.data;
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) return NextResponse.json({error:"Unauthorized"},{status:401});
  const {data:profile,error:profileError}=await supabase.from("profiles").select("timezone,allergies,dietary_restrictions,family_json").eq("id",user.id).single();
  if(profileError) throw profileError;
  const conflict=planningConflict(body.result.meals,profile);
  if(conflict) return NextResponse.json({error:conflict},{status:422});
  const date=body.week_start??dateInTimeZone(new Date(),normalizeTimeZone(profile?.timezone));
  const weekday=new Date(`${date}T12:00:00Z`).getUTCDay();
  const start=addDays(date,weekday===0?-6:1-weekday);
  const dates=Array.from({length:7},(_,i)=>addDays(start,i));
  const slots=selectedSlots(body);
  const ideas=body.result.meals;
  if(chooseMeals(ideas,new Set(ideas.keys())).length!==ideas.length||new Set(ideas.map(m=>m.date+"/"+m.slot)).size!==ideas.length)return NextResponse.json({error:"Check for duplicate meals or leftovers without a source."},{status:400});
  if(body.result.meals.some((meal)=>!dates.includes(meal.date)||!slots.includes(meal.slot))) return NextResponse.json({error:"Generated meals do not match the selected week or slots. Generate a new preview."},{status:400});
  const {data,error}=await supabase.rpc("save_household_plan",{p_payload:{
   week_start:start,regenerate:body.regenerate??false,request_id:body.request_id,meals:await preparePlanRecipes(body.result.meals),
  }});
  if(error) return NextResponse.json({error:error.message},{status:409});
  const saved=data as SavedPlan;
  enrichSavedPlanPhotos(supabase,user.id,saved);
  for(const path of ["/plan","/today","/recipes","/shop"]) revalidatePath(path);
  const result={...saved};
  delete result.photos;
  return NextResponse.json(result);
 } catch(err) { return NextResponse.json({error:err instanceof Error?err.message:"The plan could not be saved. Your existing meals were kept."},{status:500}); }
}

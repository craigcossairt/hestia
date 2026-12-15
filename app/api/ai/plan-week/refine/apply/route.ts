import { planningConflict } from "@/lib/recipes/diners";
import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { PlanRefinementSchema } from "@/lib/ai/prompts/refine-plan";
import { refineDiffWipesPlan } from "@/lib/plans/household-rescale";
import { enrichSavedPlanPhotos, preparePlanRecipes, type SavedPlan } from "@/lib/plans/save-plan";

export const maxDuration=300;
const Body=z.object({diff:PlanRefinementSchema,user_request:z.string().optional(),request_id:z.string().uuid().optional()});
export async function POST(req:NextRequest) {
 try {
  const parsed=Body.safeParse(await req.json().catch(()=>null));
  if(!parsed.success) return NextResponse.json({error:"Invalid refinement."},{status:400});
  const {diff,user_request:userRequest,request_id}=parsed.data;
  // Preserve the existing household-resize safeguard: membership changes must
  // never turn a proposed refinement into a deletion-only week wipe.
  const wipe=refineDiffWipesPlan({userRequest:userRequest??"",removeCount:diff.remove.length,addCount:diff.add.length});
  if(wipe.refuse) return NextResponse.json({error:wipe.message??"Refused to delete the week's meals."},{status:400});
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) return NextResponse.json({error:"Unauthorized"},{status:401});
  const {data:profile}=await supabase.from("profiles").select("allergies,dietary_restrictions,family_json").eq("id",user.id).single();
  if(!profile) return NextResponse.json({error:"Household settings unavailable."},{status:503});
  const sourceIds=Array.from(new Set(diff.add.flatMap(m=>m.is_leftover_of_existing_entry_id?[m.is_leftover_of_existing_entry_id]:[])));
  const existing=[];
  if(sourceIds.length){
   const {data:parents,error}=await supabase.from("meal_plan_entries").select("recipe_id")
     .eq("user_id",user.id).in("id",sourceIds).is("is_leftover_of",null).neq("status","skipped");
   if(error||parents?.length!==sourceIds.length)return NextResponse.json({error:"A leftover meal changed. Refresh the preview."},{status:409});
   const recipes=Array.from(new Set(parents.map(m=>m.recipe_id)));
   const {data:rows,error:recipeError}=await supabase.from("recipes")
     .select("name,ingredients_json,steps_json,tips_json,family_notes_json").in("id",recipes);
   if(recipeError||rows?.length!==recipes.length)return NextResponse.json({error:"Couldn’t check the leftover recipes."},{status:409});
   for(const r of rows)existing.push({recipe:{name:r.name,ingredients:r.ingredients_json??[],steps:r.steps_json??[],tips:r.tips_json??[],family_modifications:r.family_notes_json??[]}});
  }
  const conflict=planningConflict([...diff.add,...existing],profile);
  if(conflict) return NextResponse.json({error:conflict},{status:422});
  const meals=await preparePlanRecipes(diff.add.map((meal)=>({
   ...meal,is_leftover_of_index:meal.is_leftover_of_add_index,
  })));
  const {data,error}=await supabase.rpc("save_household_plan",{p_payload:{meals,remove_ids:diff.remove,request_id}});
  if(error) return NextResponse.json({error:error.message},{status:409});
  const saved=data as SavedPlan;
  enrichSavedPlanPhotos(supabase,user.id,saved);
  for(const path of ["/plan","/today","/recipes","/shop"]) revalidatePath(path);
  return NextResponse.json({ok:true,removed:saved.removed,added:saved.added});
 } catch(err) { return NextResponse.json({error:err instanceof Error?err.message:"The refinement could not be saved. Your existing meals were kept."},{status:500}); }
}

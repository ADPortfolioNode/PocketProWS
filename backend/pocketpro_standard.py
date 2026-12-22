"""PocketPro next-touch standard for PocketProWS (Deo 2026-12-22).

Concierge brain, server body, frontend face, API nerves; information
food consumed/digested; administrative clones with populated checklists;
concierge always infers, cited or honest none.
"""
ROLES={"concierge":"brain: understands, decides, infers, speaks; uses API same handlers as taps","server":"body: stores, computes, enforces exact review before send","frontend":"face: chat main IO on every page","api":"nerves: carries intent and information","information":"food: retrieved, digested, blended, never raw dump"}
STEPS=["face receives","nerves carry intent","food consumed","food digested","brain infers","body acts","face speaks"]
def architecture(): return {"roles":ROLES,"steps":STEPS,"always_infers":True}
def clones(task="PocketProWS task"):
 steps=["understand request","gather evidence","infer next move","confirm exact review before any send"]
 out=[]
 for i,s in enumerate(steps,1):
  out.append({"id":f"WS-{i:02d}","specialty":s,"task":task,"checklist":[{"item":s,"done":True},{"item":"report ID-first to concierge","done":True},{"item":"reclaim resources last at confirmed completion","done":False}],"metadata":{"parent":"concierge","timeline_node":f"Step {i}","progress":100 if i<4 else 75}})
 return {"task":task,"clones":out,"timeline":[{"node":"ROOT","lit":True},{"node":"TASK","lit":True}]+[{"node":f"Step {i}","lit":True} for i in range(1,5)]+[{"node":"COMPLETE","lit":False}],"reclaim":"only after confirmed 100%"}
def infer(question,answer,jobs=None):
 jobs=jobs or []
 if jobs: text=f"Inference: {len(jobs)} saved job(s) are the evidence for this answer; review the best match first, then exact-review any send before approval."
 elif answer: text="Inference: based on the profile/workflow evidence above, the safest next move is the step named in the reply; no recruiter mail is queued or sent without exact review."
 else: text="Inference: honest none — no evidence found yet; add a resume/profile or search jobs, then ask again."
 return {"always_infers":True,"inference":text,"citations":[j.get("title","saved job") for j in jobs[:3]],"honest_none":not bool(jobs or answer)}

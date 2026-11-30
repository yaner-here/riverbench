"""Re-evaluate the 5s3s bet-size mix from independently exported river strategies."""
import argparse
import json
from pathlib import Path
import subprocess

from bench import HERE, case, canon, native_input, native_action, replay
from policy_audit import audit


def extract(result,live):
    policy={}
    for row in result["strategy"]:
        steps=[]
        for step in row["history"].split("/") if row["history"] else []:
            seat, move=step.split(":",1)
            steps.append(f"{live.index(int(seat))}:{move}")
        policy.setdefault("/".join(steps),{})[canon("".join(row["hand"]))]={
            native_action(a):a["probability"] for a in row["actions"]}
    return policy


def diagnosis(cli):
    n,hand=18,"3s5s"
    s,live,_=replay(cli,n)
    _,board,pot,_,_,_,ranges=case(n)
    shift=pot/2-s["seats"][live[0]]["committed"]
    ext=json.loads((HERE/"references.json").read_text())[str(n)]["policy"]
    def summarize(profile, tolerance):
        verified=audit(profile,ranges,board,pot,tolerance)
        mix=profile[""][hand]
        ev={a:v+shift for a,v in verified["root_action_evs"][hand].items()}
        best=max(ev.values())
        return dict(probabilities=mix,action_evs=ev,nash_conv=verified["nash_conv"],
                    conditional_loss_to_best_action=sum(w*(best-ev[a]) for a,w in mix.items()))
    external=summarize(ext,1e-6)
    outputs={}
    for it in (64,1500,6000):
        r=json.loads(subprocess.check_output(
            [cli,"compact","-","--algorithm","cfr_plus","--iterations",str(it)],
            input=native_input(n,s),text=True,timeout=180))
        profile=extract(r,live)
        metrics=summarize(profile,1e-10)
        row=next(row for row in r["strategy"] if not row["history"] and canon("".join(row["hand"]))==hand)
        assert row["reach"]>0
        for a in row["actions"]:
            assert abs(a["conditional_ev"]-metrics["action_evs"][native_action(a)]) < 1e-8
        metrics["root_hand_reach"]=row["reach"]
        # Counterfactual: replace just this hand's root mix, holding all later
        # actions, the opponent and every other hand fixed at the external profile.
        change=sum((metrics["probabilities"][a]-external["probabilities"][a])*external["action_evs"][a]
                   for a in external["action_evs"])
        metrics["conditional_gain_of_our_mix_in_external_profile"]=change
        outputs[it]=metrics
    return dict(case=n,seat=live[0],hand=hand,board=board,pot=pot,history="river root",
                utility_unit="net chips since start of hand",external_dcfr10001=external,riverbench_cfr_plus=outputs)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli",type=Path)
    print(json.dumps(diagnosis(parser.parse_args().cli.resolve()),indent=2))

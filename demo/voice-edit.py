# Voice edit: cuts, pauses, gentle noise reduction, loudness. Nothing re-ordered, spliced in or re-timed.
# Re-run after changing a pause:  python demo/voice-edit.py  (from the project root)
import subprocess, numpy as np, json, re
SR=48000; SRC="demo/narration/Recording (3).m4a"; OUT="demo/narration/voice-2.wav"; LEAD=0.5; TAIL=2.0
# (id, source start, source end, pause after)
P=[("p1",11.50,15.88,.5),("p2",15.98,17.45,.7),("p3",17.82,23.15,1.2),("p4",24.66,28.12,.7),("p5",28.38,37.22,1.2),
("p6",38.64,40.15,.8),("p7",41.90,46.45,1.3),("p8",46.66,47.65,.9),("p9",48.12,51.15,.6),("p10",51.52,54.10,1.2),
("p11",54.50,56.00,.8),("p12",56.42,58.46,.6),("p13",60.92,64.25,.9),("p14",64.96,66.29,1.2),("p15",70.70,72.25,1.8),
("p16",72.45,75.30,1.6),("p17",75.95,76.74,.9),("p18",76.82,78.62,1.4),("p19",78.76,82.30,.8),("p20",83.02,88.60,1.5),
("p21",88.72,93.15,.35),("p22",93.60,95.08,1.2),("p23",95.80,97.05,.5),("p24",97.28,99.25,.7),("p25",99.45,102.62,.7),
("p26",102.68,104.85,.9),("p27",105.05,106.00,.5),("p28",106.22,108.00,TAIL)]
assert all(a[2] <= b[1] for a, b in zip(P, P[1:])), "cuts only: phrases stay in the recorded order"
def pipe(args,data=None):
    return np.frombuffer(subprocess.run(["ffmpeg","-v","error",*args,"-f","f32le","-"],input=data,capture_output=True,check=True).stdout,dtype=np.float32).copy()
a=pipe(["-i",SRC,"-ac","1","-ar",str(SR),"-af","highpass=f=70,afftdn=nr=10:nf=-50:tn=1"])
def cut(s,e,fin=.015,fout=.05):
    x=a[int(s*SR):int(e*SR)].copy(); n,m=int(fin*SR),int(fout*SR)
    x[:n]*=np.linspace(0,1,n); x[-m:]*=np.linspace(1,0,m); return x
room=a[int(9.0*SR):int(10.0*SR)]            # the take's own quiet, between the false start and the heading
def quiet(sec):
    n=int(sec*SR); r=np.concatenate([room,room[::-1]]); return np.tile(r,n//len(r)+1)[:n].copy()
out=[quiet(LEAD)]; t=LEAD; tl=[]
for pid,s,e,gap in P:
    x=cut(s,e); out.append(x); tl.append({"id":pid,"src":[s,e],"start":round(t,3),"end":round(t+len(x)/SR,3)}); t+=len(x)/SR
    out.append(quiet(gap)); t+=gap
y=np.concatenate(out).astype(np.float32)
raw=["-f","f32le","-ar",str(SR),"-ac","1","-i","-"]
def ff(extra): return subprocess.run(["ffmpeg","-hide_banner",*raw,*extra],input=y.tobytes(),capture_output=True,check=True)
T="I=-16:TP=-2:LRA=11"
err=ff(["-af",f"loudnorm={T}:print_format=json","-f","null","-"]).stderr.decode()
m=json.loads(err[err.rindex("{"):err.rindex("}")+1])
# static gain to -16 LUFS, then a limiter for the few peaks: no dynamic squashing
gain=-15.3-float(m["input_i"])
ff(["-y","-af",f"volume={gain:.2f}dB,alimiter=limit=0.79:attack=3:release=60:level=disabled","-c:a","pcm_s24le",OUT])
json.dump({"total":round(len(y)/SR,3),"phrases":tl},open("tools/.tmp/video2/timeline.json","w"),indent=1)
chk=subprocess.run(["ffmpeg","-hide_banner","-i",OUT,"-af","ebur128=peak=true","-f","null","-"],capture_output=True).stderr.decode()
print("total %.2f s, gain %.1f dB"%(len(y)/SR,gain), re.findall(r"I:\s+(-?[\d.]+) LUFS",chk)[-1],"LUFS, TP",re.findall(r"Peak:\s+(-?[\d.]+) dBFS",chk)[-1])

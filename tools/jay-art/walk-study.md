# Jay, study 01 • The absorbed scholar

Run `node tools/jay-art/walk-study.mjs Jay-Walk.html` from the repository root with Node 22.13+ and open the output offline. The command runs the checks before writing. Omit the output argument for checks alone. The adjacent HTML file is a template.

Both figures use the same 28 joints, parent links, reference walk and foot solver. The left uses zero personality strength. The right uses the live driver's 0.75. The comparison isolates the acting layer, not a replay of an earlier build. The idle and run options show existing reference poses with ground correction. They omit driver transitions and costume deformation.

## Acting notes

Jay has spotted something on the page and is still working it out. His left elbow stays folded while his right arm reaches into the stride. The shoulders tip into each step, the head responds a little later, and the gaze stays near the horizon. The lead hand rises once per full cycle. Check the silhouette at half speed and watch the floor ticks during support.

The source in `apps/extension/assets/jay/clips.json` credits Quaternius via KinemIQ, CC0 1.0. We use the full walk (40 samples, 1.30 s), idle (39 samples, 2.50 s) and run (27 samples, 0.867 s) tracks at their stored timestamps. The gait phase follows distance in play. At the study speed the 1.4 m walk repeats every 0.966 s. Left and right support start at 10% and 60%. Upper-body rotations do not retime the legs.

## Reference notes

- [Pixar rigging Q&A](https://sciencebehindpixar.org/pipeline/rigging), [JP Sans on balance](https://www.youtube.com/watch?v=iu1knDJY-pA) and [AnimSchool walk poses](https://www.youtube.com/watch?v=15yLGdR1Tmo) informed the choice to review key poses and support before adding arm accents.
- [Motion Frame Omission for Cartoon-like Effects](https://www.cgg.cs.tsukuba.ac.jp/projects/2013/motion_frame_omission/data/gcad.pdf) is a timing reference. Here the hand sustains a readable gesture while contact stays continuous.
- [AnimSchool on idle acting](https://blog.animschool.edu/2024/06/14/breathing-life-into-idle-animations/) suggests a useful next question. What is Jay listening for while he waits? Try a small weight shift followed by a quiet breath.
- [Run cycle breakdown](https://www.youtube.com/watch?v=dqrq-TT-iFU) is a reference for the next locomotion pass. Preserve a clear flight phase and decide when the folded arm needs to open for balance.
